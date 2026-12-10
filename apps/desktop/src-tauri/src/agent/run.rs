use super::config;
use super::permission::{self, Action, Decision, Rule};
use super::tools::{self, Risk, ToolContext};
use super::{Answer, Approvals};
use crate::connect::http::ChatTarget;
use crate::library::privacy::Provider;
use crate::llm::commands::{stream_completion, ChatEvent, StreamStats};
use crate::mcp::{McpHub, McpTool};
use airlock_harness::mcp::ServerKind;
use airlock_harness::permissions::Effect;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

/// A reply may use tools several times in a row (look, then read, then answer). The cap stops a
/// model that keeps calling tools without ever answering.
const MAX_STEPS: usize = 6;
const APPROVAL_TIMEOUT: Duration = Duration::from_secs(300);

/// Decision (security): under a cloud model, output from this computer leaves it, so such a
/// tool always asks, whatever rules or remembered grants say. A deny still wins.
fn cloud_guard(decision: Decision, provider: Provider, reads_local: bool) -> Decision {
    match decision {
        Decision::Allow if provider == Provider::Cloud && reads_local => Decision::Ask,
        other => other,
    }
}

/// An MCP tool's shared effect as this app's risk: sending and private reads always ask.
fn risk_of(effect: Effect) -> Risk {
    match effect {
        Effect::Read | Effect::Web => Risk::Read,
        Effect::Write => Risk::Write,
        Effect::Private | Effect::Outbound | Effect::Spend => Risk::Ask,
    }
}

/// Waits for the person's answer. Stopping the reply, or waiting too long, counts as a no.
async fn wait_for_answer(
    rx: tokio::sync::oneshot::Receiver<Answer>,
    cancel: &AtomicBool,
) -> Answer {
    tokio::pin!(rx);
    let started = std::time::Instant::now();
    loop {
        tokio::select! {
            answer = &mut rx => return answer.unwrap_or(Answer::Deny),
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if cancel.load(Ordering::SeqCst) || started.elapsed() > APPROVAL_TIMEOUT {
                    return Answer::Deny;
                }
            }
        }
    }
}

/// A tool the model was offered this turn: built in, or from an MCP server.
#[derive(Clone, Copy)]
enum Callable<'a> {
    Builtin(&'static tools::ToolDef),
    Mcp(&'a McpTool),
}

/// One call to judge and, if allowed, run.
struct Call<'a> {
    id: &'a str,
    name: &'a str,
    title: &'a str,
}

/// Turns a decision into a go or a reason not to, asking the person when the decision says so.
/// "Always" is remembered as an allow rule for this tool.
async fn approve(
    app: &AppHandle,
    config: &mut config::AgentConfig,
    call: &Call<'_>,
    risk: Risk,
    decision: Decision,
    cancel: &AtomicBool,
    on_event: &Channel<ChatEvent>,
) -> Result<(), String> {
    match decision {
        Decision::Allow => Ok(()),
        Decision::Deny(why) => Err(why),
        Decision::Ask => {
            let approvals = app.state::<Approvals>();
            let rx = approvals.ask(call.id);
            let _ = on_event.send(ChatEvent::ToolApproval {
                call_id: call.id.to_string(),
                name: call.name.to_string(),
                title: call.title.to_string(),
                risk,
            });
            let answer = wait_for_answer(rx, cancel).await;
            approvals.forget(call.id);
            match answer {
                Answer::Deny => Err("The user declined, so it was not done.".to_string()),
                Answer::Once => Ok(()),
                Answer::Always => {
                    config.grants.push(Rule {
                        action: Action::Allow,
                        tool: call.name.to_string(),
                        pattern: None,
                    });
                    let _ = config::save(app, config);
                    Ok(())
                }
            }
        }
    }
}

/// Checks the arguments, judges the call, asks if needed, then runs it. Returns the text the
/// model sees and whether it is an error.
#[allow(clippy::too_many_arguments)]
async fn run_call(
    app: &AppHandle,
    config: &mut config::AgentConfig,
    provider: Provider,
    callable: Callable<'_>,
    call: &Call<'_>,
    args: Value,
    cancel: &AtomicBool,
    on_event: &Channel<ChatEvent>,
) -> (String, bool) {
    let checked = match callable {
        Callable::Builtin(d) => permission::check_args(d, &args).map(|()| args),
        Callable::Mcp(t) => airlock_harness::schema::check(&t.schema, args)
            .map_err(|p| format!("The arguments do not fit this tool: {}", p.join("; "))),
    };
    let args = match checked {
        Ok(a) => a,
        Err(problem) => return (problem, true),
    };
    let (risk, reads_local) = match callable {
        Callable::Builtin(d) => (d.risk, d.reads_local),
        Callable::Mcp(t) => (risk_of(t.effect), t.kind == ServerKind::Local),
    };
    let decision = cloud_guard(
        permission::decide_named(
            config.mode,
            &config.rules,
            &config.grants,
            call.name,
            risk,
            &args,
        ),
        provider,
        reads_local,
    );
    if let Err(why) = approve(app, config, call, risk, decision, cancel, on_event).await {
        return (why, true);
    }
    let out = match callable {
        Callable::Builtin(d) => {
            let ctx = ToolContext {
                app: app.clone(),
                config: config.clone(),
                provider,
            };
            (d.run)(ctx, args).await
        }
        Callable::Mcp(t) => app.state::<McpHub>().call(t, args).await,
    };
    match out {
        Ok(text) => (tools::clip(text), false),
        Err(e) => (e, true),
    }
}

/// Streams a reply and runs any tools the model asks for, then lets it continue, until it
/// answers in plain text. Every step is sent to the screen as it happens.
pub async fn chat_loop(
    app: &AppHandle,
    target: &ChatTarget,
    mut messages: Vec<Value>,
    cancel: &AtomicBool,
    on_event: &Channel<ChatEvent>,
) -> Result<StreamStats, String> {
    let mut config = config::load(app);
    let provider = if target.local {
        Provider::Local
    } else {
        Provider::Cloud
    };
    let active = tools::active(&config);
    let mcp_tools = if config.enabled {
        app.state::<McpHub>().tools(app).await
    } else {
        vec![]
    };
    let mut specs = tools::specs(&active);
    specs.extend(mcp_tools.iter().map(McpTool::spec));
    let mut stats = StreamStats::default();

    for step in 0..MAX_STEPS {
        let mut body = json!({ "messages": messages, "stream": true });
        if !specs.is_empty() {
            body["tools"] = json!(specs);
        }
        let mut text = String::new();
        let outcome = stream_completion(target, body, cancel, |e| {
            if let ChatEvent::Text { delta } = &e {
                text.push_str(delta);
            }
            let _ = on_event.send(e);
        })
        .await?;
        stats = StreamStats {
            calls: vec![],
            ..outcome.clone()
        };
        if outcome.calls.is_empty() || cancel.load(Ordering::SeqCst) {
            return Ok(stats);
        }

        let calls: Vec<_> = outcome
            .calls
            .into_iter()
            .enumerate()
            .map(|(i, mut c)| {
                if c.id.is_empty() {
                    c.id = format!("call_{step}_{i}");
                }
                c
            })
            .collect();
        messages.push(json!({
            "role": "assistant",
            "content": text,
            "tool_calls": calls.iter().map(|c| json!({
                "id": c.id,
                "type": "function",
                "function": { "name": c.name, "arguments": c.arguments },
            })).collect::<Vec<_>>(),
        }));

        for call in calls {
            let args: Value = serde_json::from_str(&call.arguments).unwrap_or_else(|_| json!({}));
            // A model can only use a tool that was offered to it in this very request.
            let callable = tools::find(&call.name)
                .filter(|d| active.iter().any(|t| t.name == d.name))
                .map(Callable::Builtin)
                .or_else(|| {
                    mcp_tools
                        .iter()
                        .find(|t| t.exposed == call.name)
                        .map(Callable::Mcp)
                });
            let title = match callable {
                Some(Callable::Builtin(d)) => (d.describe)(&args),
                Some(Callable::Mcp(t)) => format!("Using {} on {}", t.tool, t.server_name),
                None => format!("Using {}", call.name),
            };
            let _ = on_event.send(ChatEvent::ToolCall {
                call_id: call.id.clone(),
                name: call.name.clone(),
                arguments: call.arguments.clone(),
                title: title.clone(),
            });

            let (output, is_error) = match callable {
                None => ("That tool is not available.".to_string(), true),
                Some(c) => {
                    let this = Call {
                        id: &call.id,
                        name: &call.name,
                        title: &title,
                    };
                    run_call(app, &mut config, provider, c, &this, args, cancel, on_event).await
                }
            };
            let _ = on_event.send(ChatEvent::ToolResult {
                call_id: call.id.clone(),
                output: output.clone(),
                is_error,
            });
            messages.push(json!({ "role": "tool", "tool_call_id": call.id, "content": output }));
            if cancel.load(Ordering::SeqCst) {
                return Ok(stats);
            }
        }
    }
    let _ = on_event.send(ChatEvent::Text {
        delta:
            "\n\nI stopped after several tool steps without a final answer. Ask again to continue."
                .into(),
    });
    Ok(stats)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tool(name: &str) -> &'static tools::ToolDef {
        tools::find(name).expect("tool exists")
    }

    #[test]
    fn a_cloud_model_must_ask_before_local_data_leaves() {
        let d = cloud_guard(
            Decision::Allow,
            Provider::Cloud,
            tool("search_library").reads_local,
        );
        assert_eq!(d, Decision::Ask);
    }

    #[test]
    fn a_local_model_keeps_the_allow() {
        let d = cloud_guard(
            Decision::Allow,
            Provider::Local,
            tool("search_library").reads_local,
        );
        assert_eq!(d, Decision::Allow);
    }

    #[test]
    fn tools_without_local_data_stay_allowed_under_a_cloud_model() {
        let d = cloud_guard(
            Decision::Allow,
            Provider::Cloud,
            tool("get_time").reads_local,
        );
        assert_eq!(d, Decision::Allow);
    }

    #[test]
    fn mcp_sends_and_private_reads_always_ask() {
        assert_eq!(risk_of(Effect::Private), Risk::Ask);
        assert_eq!(risk_of(Effect::Outbound), Risk::Ask);
        assert_eq!(risk_of(Effect::Write), Risk::Write);
        assert_eq!(risk_of(Effect::Web), Risk::Read);
    }

    #[test]
    fn a_deny_still_wins_under_a_cloud_model() {
        let d = cloud_guard(
            Decision::Deny("no".into()),
            Provider::Cloud,
            tool("read_item").reads_local,
        );
        assert_eq!(d, Decision::Deny("no".into()));
    }
}
