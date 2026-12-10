//! A run as a tree of agents with the steps each took, built only from stored events. Port of
//! `buildActivity` in apps/cloud/src/harness/activity.ts; both must turn
//! `packages/catalog/harness/activity-events.json` into `activity-expected.json`.

use crate::events::{step_kind, Card, Decision, Resolution, RunEvent};
use crate::permissions::Effect;
use crate::store::{Trigger, Usage};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;

/// One stored event, as the run log keeps it.
#[derive(Debug, Clone, Deserialize)]
pub struct StoredEvent {
    pub seq: u64,
    pub at: String,
    pub event: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub seq: u64,
    pub at: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub call_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval_id: Option<String>,
    pub tool: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effect: Option<Effect>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ok: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub card: Option<Card>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolution: Option<Resolution>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStats {
    pub model_calls: u32,
    pub model_ms: u64,
    pub tool_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_token_ms: Option<u64>,
    pub tokens: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentActivity {
    pub run_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_run_id: Option<String>,
    pub agent: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trigger: Option<Trigger>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// A run status, or `running` until its `run.end`.
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<Usage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<String>,
    pub stats: AgentStats,
    pub steps: Vec<Step>,
    pub helpers: Vec<AgentActivity>,
}

const CLIP: usize = 300;

/// Same as cloud's `clipText`: at most `max` characters, the last one an ellipsis when cut.
pub fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_owned();
    }
    let mut out: String = s.chars().take(max - 1).collect();
    out.push('…');
    out
}

fn name_of<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v)
        .ok()
        .and_then(|x| x.as_str().map(str::to_owned))
        .unwrap_or_default()
}

fn blank_step(seq: u64, at: &str, kind: &str, tool: &str) -> Step {
    Step {
        seq,
        at: at.to_owned(),
        kind: kind.to_owned(),
        step: None,
        call_id: None,
        approval_id: None,
        tool: tool.to_owned(),
        effect: None,
        target: None,
        args: None,
        request: None,
        ok: None,
        ms: None,
        preview: None,
        card: None,
        resolution: None,
    }
}

/// Where a step lives: which agent, and its index in that agent's steps.
type Slot = (usize, usize);

/// The run `root` and its helpers. Events of other runs and types nobody draws are ignored.
pub fn build_activity(root: &str, events: &[StoredEvent]) -> Option<AgentActivity> {
    let mut agents: Vec<AgentActivity> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    let mut tasks: HashMap<String, String> = HashMap::new();
    let mut calls: HashMap<String, Slot> = HashMap::new();
    let mut asked: HashMap<String, Slot> = HashMap::new();

    for stored in events {
        let Ok(event) = serde_json::from_value::<RunEvent>(stored.event.clone()) else {
            continue;
        };
        let (seq, at) = (stored.seq, stored.at.as_str());
        if let RunEvent::AgentSpawn {
            child_run_id, task, ..
        } = &event
        {
            tasks.insert(child_run_id.clone(), task.clone());
        }
        if let RunEvent::RunStart {
            run_id,
            agent,
            trigger,
            model,
            parent_run_id,
            ..
        } = &event
        {
            index.insert(run_id.clone(), agents.len());
            agents.push(AgentActivity {
                run_id: run_id.clone(),
                parent_run_id: parent_run_id.clone(),
                agent: agent.clone(),
                task: None,
                trigger: Some(*trigger),
                model: Some(model.clone()),
                status: "running".into(),
                usage: None,
                started_at: Some(at.to_owned()),
                ended_at: None,
                stats: AgentStats::default(),
                steps: vec![],
                helpers: vec![],
            });
            continue;
        }
        let run_id = match &event {
            RunEvent::RunEnd { run_id, .. }
            | RunEvent::ModelEnd { run_id, .. }
            | RunEvent::ToolStart { run_id, .. }
            | RunEvent::ToolEnd { run_id, .. }
            | RunEvent::PermissionDecided { run_id, .. }
            | RunEvent::ApprovalRequested { run_id, .. }
            | RunEvent::ApprovalResolved { run_id, .. } => run_id,
            _ => continue,
        };
        let Some(&i) = index.get(run_id) else {
            continue;
        };
        let agent = &mut agents[i];
        match event {
            RunEvent::RunEnd { status, usage, .. } => {
                agent.status = name_of(&status);
                agent.stats.tokens = usage.input + usage.output;
                agent.usage = Some(usage);
                agent.ended_at = Some(at.to_owned());
            }
            RunEvent::ModelEnd {
                ms, step, ttft_ms, ..
            } => {
                agent.stats.model_ms += ms;
                if step.is_some() {
                    agent.stats.model_calls += 1;
                }
                if agent.stats.first_token_ms.is_none() {
                    agent.stats.first_token_ms = ttft_ms;
                }
            }
            RunEvent::ToolStart {
                call_id,
                tool,
                effect,
                target,
                args,
                step,
                ..
            } => {
                let mut s = blank_step(seq, at, step_kind(effect, target.as_deref()), &tool);
                s.step = step;
                s.call_id = Some(call_id.clone());
                s.effect = Some(effect);
                s.target = target;
                s.args = args;
                calls.insert(call_id, (i, agent.steps.len()));
                agent.steps.push(s);
            }
            RunEvent::ToolEnd {
                call_id,
                ok,
                ms,
                preview,
                card,
                ..
            } => {
                agent.stats.tool_ms += ms;
                if let Some(&(a, k)) = calls.get(&call_id) {
                    let s = &mut agents[a].steps[k];
                    s.ok = Some(ok);
                    s.ms = Some(ms);
                    if preview.is_some() {
                        s.preview = preview;
                    }
                    if card.is_some() {
                        s.card = card;
                    }
                }
            }
            // "ask" verdicts show up as approval requests, which carry the call id; only refusals here.
            RunEvent::PermissionDecided {
                tool,
                decision: Decision::Deny,
                reason,
                target,
                ..
            } => {
                let mut s = blank_step(seq, at, "blocked", &tool);
                s.preview = Some(reason);
                s.target = target;
                agent.steps.push(s);
            }
            RunEvent::ApprovalRequested {
                approval_id,
                call_id,
                tool,
                args,
                ..
            } => {
                let mut s = blank_step(seq, at, "asked", &tool);
                s.call_id = Some(call_id.clone());
                s.approval_id = Some(approval_id);
                s.args = Some(clip(&serde_json::to_string(&args).unwrap_or_default(), 500));
                s.request = Some(if args.is_null() {
                    Value::Object(Default::default())
                } else {
                    args
                });
                asked.insert(call_id, (i, agent.steps.len()));
                agent.steps.push(s);
            }
            RunEvent::ApprovalResolved {
                call_id, decision, ..
            } => {
                if let Some(&(a, k)) = asked.get(&call_id) {
                    agents[a].steps[k].resolution = Some(decision);
                }
            }
            _ => {}
        }
    }

    for agent in &mut agents {
        agent.task = tasks.get(&agent.run_id).cloned();
    }
    assemble(root, &mut agents, &index)
}

/// Moves each helper under its parent, in the order the helpers started.
fn assemble(
    id: &str,
    agents: &mut [AgentActivity],
    index: &HashMap<String, usize>,
) -> Option<AgentActivity> {
    let i = *index.get(id)?;
    let children: Vec<String> = agents
        .iter()
        .filter(|a| a.parent_run_id.as_deref() == Some(id) && a.run_id != id)
        .map(|a| a.run_id.clone())
        .collect();
    let helpers = children
        .iter()
        .filter_map(|c| assemble(c, agents, index))
        .collect();
    let mut agent = agents[i].clone();
    agent.helpers = helpers;
    Some(agent)
}

/// `clip` at the preview length both builders use.
pub fn clip_preview(s: &str) -> String {
    clip(s, CLIP)
}

#[cfg(test)]
mod tests {
    use super::*;

    const EVENTS: &str = include_str!("../../../packages/catalog/harness/activity-events.json");
    const EXPECTED: &str = include_str!("../../../packages/catalog/harness/activity-expected.json");

    /// JSON numbers by value: Rust writes `0.0` where JavaScript writes `0`.
    fn numbers_as_f64(v: Value) -> Value {
        match v {
            Value::Number(n) => serde_json::json!(n.as_f64()),
            Value::Array(a) => Value::Array(a.into_iter().map(numbers_as_f64).collect()),
            Value::Object(o) => {
                Value::Object(o.into_iter().map(|(k, v)| (k, numbers_as_f64(v))).collect())
            }
            other => other,
        }
    }

    #[test]
    fn builds_the_same_tree_as_cloud() {
        let file: Value = serde_json::from_str(EVENTS).unwrap();
        let events: Vec<StoredEvent> = serde_json::from_value(file["events"].clone()).unwrap();
        let tree = build_activity(file["root"].as_str().unwrap(), &events).expect("a tree");
        let expected: Value = serde_json::from_str(EXPECTED).unwrap();
        assert_eq!(
            numbers_as_f64(serde_json::to_value(&tree).unwrap()),
            numbers_as_f64(expected)
        );
    }

    #[test]
    fn an_unknown_run_has_no_tree_and_clipping_matches_cloud() {
        assert!(build_activity("nope", &[]).is_none());
        assert_eq!(clip("abcdef", 4), "abc…");
        assert_eq!(clip("abc", 4), "abc");
    }
}
