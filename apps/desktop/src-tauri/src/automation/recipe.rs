use crate::connect::{self, ModelRef};
use crate::lanes::{self, Lane};
use crate::llm::commands::{ask_once, local_target};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::AppHandle;

const MAX_STEPS: usize = 8;
/// Models tried per step: the first choice and up to two fallbacks.
const MAX_MODELS: usize = 3;

/// Which model answers a step.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "source", rename_all = "snake_case")]
pub enum ModelChoice {
    /// The chat model on this computer.
    Local,
    Linked(ModelRef),
}

/// One step. Each step gets the previous step's output as its input.
/// Decision (security): no step reads the library yet. One that does must go through the
/// privacy gateway with `Provider::Cloud` whenever a later step uses a linked model.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Step {
    /// A web page as markdown, rendered on a linked account.
    ReadPage { connection_id: String, url: String },
    /// Runs the instruction on the input. Models are tried in order until one answers.
    Ask {
        instruction: String,
        models: Vec<ModelChoice>,
    },
    /// Saves the input as a note in the library; passes it on unchanged.
    SaveNote { title: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct Recipe {
    pub steps: Vec<Step>,
}

/// Refuses a recipe that cannot run, before it is saved.
pub fn validate(recipe: &Recipe) -> Result<(), String> {
    if recipe.steps.is_empty() {
        return Err("Add at least one step.".into());
    }
    if recipe.steps.len() > MAX_STEPS {
        return Err(format!("Use at most {MAX_STEPS} steps."));
    }
    for (i, step) in recipe.steps.iter().enumerate() {
        let n = i + 1;
        match step {
            Step::ReadPage { url, .. } => {
                connect::web_url(url).map_err(|e| format!("Step {n}: {e}"))?;
            }
            Step::Ask {
                instruction,
                models,
            } => {
                if instruction.trim().is_empty() {
                    return Err(format!("Step {n}: say what the model should do."));
                }
                if models.is_empty() || models.len() > MAX_MODELS {
                    return Err(format!("Step {n}: choose 1 to {MAX_MODELS} models."));
                }
            }
            Step::SaveNote { title } if title.trim().is_empty() => {
                return Err(format!("Step {n}: give the note a title."));
            }
            Step::SaveNote { .. } => {}
        }
    }
    Ok(())
}

/// The lane a model runs on: the local GPU, or the linked account's own limit.
fn lane_for(model: &ModelChoice) -> Lane {
    match model {
        ModelChoice::Local => Lane::Gpu,
        ModelChoice::Linked(m) => Lane::Net(m.connection_id.clone()),
    }
}

async fn ask_with(
    app: &AppHandle,
    model: &ModelChoice,
    instruction: &str,
    input: &str,
    cancel: &AtomicBool,
) -> Result<String, String> {
    let _turn = lanes::enter(app, &lane_for(model)).await?;
    match model {
        ModelChoice::Local => {
            let (target, _busy) = local_target(app).await?;
            ask_once(&target, instruction, input, cancel).await
        }
        ModelChoice::Linked(m) => {
            let target = connect::chat_target(app, m).await?;
            ask_once(&target, instruction, input, cancel).await
        }
    }
}

/// Tries each model in turn. The run log names any fallback, so a person can see why.
async fn ask(
    app: &AppHandle,
    instruction: &str,
    models: &[ModelChoice],
    input: &str,
    cancel: &AtomicBool,
) -> Result<String, String> {
    let mut problems = Vec::new();
    for model in models {
        match ask_with(app, model, instruction, input, cancel).await {
            Ok(answer) => return Ok(answer),
            Err(e) => {
                log::warn!("Recipe model {model:?} failed, trying the next: {e}");
                problems.push(e);
            }
        }
    }
    Err(problems.join(" Then: "))
}

async fn run_step(
    app: &AppHandle,
    step: &Step,
    input: String,
    cancel: &AtomicBool,
) -> Result<String, String> {
    match step {
        Step::ReadPage { connection_id, url } => {
            let _turn = lanes::enter(app, &Lane::Net(connection_id.clone())).await?;
            connect::read_page(app, connection_id, url).await
        }
        Step::Ask {
            instruction,
            models,
        } => ask(app, instruction, models, &input, cancel).await,
        Step::SaveNote { title } => {
            crate::library::write_note(app, title.trim(), &input)?;
            Ok(input)
        }
    }
}

/// Runs the steps in order and returns a one-line result for the run history.
pub async fn run(app: &AppHandle, recipe: &Recipe, cancel: &AtomicBool) -> Result<String, String> {
    validate(recipe)?;
    let mut carry = String::new();
    for (i, step) in recipe.steps.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            return Err("Stopped.".into());
        }
        carry = run_step(app, step, carry, cancel)
            .await
            .map_err(|e| format!("Step {}: {e}", i + 1))?;
    }
    Ok(format!("Done. {}", crate::library::preview_of(&carry)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask_step(models: Vec<ModelChoice>) -> Step {
        Step::Ask {
            instruction: "Summarize".into(),
            models,
        }
    }

    #[test]
    fn an_empty_recipe_is_refused() {
        assert!(validate(&Recipe { steps: vec![] }).is_err());
    }

    #[test]
    fn a_step_without_models_is_refused() {
        assert!(validate(&Recipe { steps: vec![ask_step(vec![])] }).is_err());
    }

    #[test]
    fn a_local_file_url_is_refused() {
        let step = Step::ReadPage {
            connection_id: "c".into(),
            url: "file:///etc/passwd".into(),
        };
        assert!(validate(&Recipe { steps: vec![step] }).is_err());
    }

    #[test]
    fn a_read_then_ask_then_save_recipe_is_accepted() {
        let steps = vec![
            Step::ReadPage {
                connection_id: "c".into(),
                url: "https://example.com".into(),
            },
            ask_step(vec![ModelChoice::Local]),
            Step::SaveNote {
                title: "Daily".into(),
            },
        ];
        assert!(validate(&Recipe { steps }).is_ok());
    }

    #[test]
    fn local_models_use_the_gpu_lane() {
        assert_eq!(lane_for(&ModelChoice::Local), Lane::Gpu);
    }

    #[test]
    fn recipes_round_trip_as_tagged_json() {
        let recipe = Recipe {
            steps: vec![ask_step(vec![ModelChoice::Linked(ModelRef {
                connection_id: "cf-1".into(),
                model: "@cf/a".into(),
            })])],
        };
        let text = serde_json::to_string(&recipe).expect("serialize");
        assert_eq!(serde_json::from_str::<Recipe>(&text).ok(), Some(recipe));
    }
}
