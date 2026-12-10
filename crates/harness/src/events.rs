//! Run events, as listed in `packages/catalog/harness/events.json` (shared with `apps/cloud`).
//! Tests check every example in that file against this enum, so the two cannot drift.

use crate::permissions::Effect;
use crate::store::{RunStatus, Trigger, Usage};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::OnceLock;

const SHARED: &str = include_str!("../../../packages/catalog/harness/events.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeltaKind {
    Text,
    Reasoning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Decision {
    Allow,
    Ask,
    Deny,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Resolution {
    Approved,
    Rejected,
    Expired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FinishAction {
    Webhook,
    Email,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Found {
    pub title: String,
    pub url: String,
}

/// A tool result in a shape the inspector can draw (`cards` in events.json). The model sees only text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Card {
    Search {
        query: String,
        results: Vec<Found>,
    },
    Page {
        url: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        chars: u64,
    },
    Pages {
        site: String,
        urls: Vec<String>,
    },
    Message {
        to: String,
        subject: String,
    },
    Note {
        text: String,
    },
    /// Unified diff with 3 lines of context, kept so history shows the exact edit.
    Diff {
        path: String,
        patch: String,
        added: u64,
        removed: u64,
    },
}

/// One stream feeds the live UI, the stored timeline, the audit trail and the inspector.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all_fields = "camelCase", deny_unknown_fields)]
pub enum RunEvent {
    #[serde(rename = "run.start")]
    RunStart {
        run_id: String,
        thread_id: String,
        agent: String,
        trigger: Trigger,
        model: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        parent_run_id: Option<String>,
    },
    #[serde(rename = "context.built")]
    ContextBuilt {
        run_id: String,
        tokens: u64,
        messages: u64,
        trimmed: u64,
    },
    #[serde(rename = "model.start")]
    ModelStart {
        run_id: String,
        model: String,
        attempt: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        step: Option<u32>,
    },
    #[serde(rename = "model.delta")]
    ModelDelta {
        run_id: String,
        kind: DeltaKind,
        text: String,
    },
    #[serde(rename = "model.end")]
    ModelEnd {
        run_id: String,
        model: String,
        usage: Usage,
        ms: u64,
        finish: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        step: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        ttft_ms: Option<u64>,
    },
    #[serde(rename = "model.fallback")]
    ModelFallback {
        run_id: String,
        from: String,
        to: String,
        reason: String,
    },
    #[serde(rename = "tool.start")]
    ToolStart {
        run_id: String,
        call_id: String,
        tool: String,
        effect: Effect,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        target: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        args: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        step: Option<u32>,
    },
    #[serde(rename = "tool.end")]
    ToolEnd {
        run_id: String,
        call_id: String,
        tool: String,
        ok: bool,
        ms: u64,
        bytes: u64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        preview: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        card: Option<Card>,
    },
    #[serde(rename = "agent.spawn")]
    AgentSpawn {
        run_id: String,
        child_run_id: String,
        task: String,
    },
    #[serde(rename = "action.finished")]
    ActionFinished {
        run_id: String,
        action: FinishAction,
        target: String,
        ok: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        status: Option<u16>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    #[serde(rename = "permission.decided")]
    PermissionDecided {
        run_id: String,
        tool: String,
        decision: Decision,
        rule: String,
        reason: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        target: Option<String>,
    },
    #[serde(rename = "approval.requested")]
    ApprovalRequested {
        run_id: String,
        approval_id: String,
        call_id: String,
        tool: String,
        args: Value,
    },
    #[serde(rename = "approval.resolved")]
    ApprovalResolved {
        run_id: String,
        approval_id: String,
        call_id: String,
        tool: String,
        decision: Resolution,
    },
    #[serde(rename = "run.end")]
    RunEnd {
        run_id: String,
        status: RunStatus,
        usage: Usage,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
}

#[derive(Deserialize)]
struct Shared {
    types: serde_json::Map<String, Value>,
    #[serde(rename = "subjectKeys")]
    subject_keys: SubjectKeys,
    activity: Activity,
}

#[derive(Deserialize)]
struct SubjectKeys {
    keys: Vec<String>,
}

#[derive(Deserialize)]
struct Activity {
    rules: Vec<Rule>,
}

#[derive(Deserialize)]
struct Rule {
    effect: Option<Effect>,
    #[serde(rename = "targetIs")]
    target_is: Option<String>,
    kind: String,
}

fn shared() -> &'static Shared {
    static RULES: OnceLock<Shared> = OnceLock::new();
    RULES.get_or_init(|| serde_json::from_str(SHARED).expect("events.json is valid"))
}

/// Whether an event is live only (not stored), per `live` in events.json.
pub fn is_ephemeral(event_type: &str) -> bool {
    shared()
        .types
        .get(event_type)
        .and_then(|t| t["live"].as_bool())
        == Some(true)
}

/// The first argument in `subjectKeys` that is set, for tools that do not say what they touch.
pub fn subject_of(args: &Value) -> Option<String> {
    shared()
        .subject_keys
        .keys
        .iter()
        .find_map(|key| match &args[key.as_str()] {
            Value::String(s) if !s.trim().is_empty() => Some(s.clone()),
            Value::Number(n) => Some(n.to_string()),
            _ => None,
        })
}

/// How the inspector names a step, per `activity.rules` in events.json (first match wins).
pub fn step_kind(effect: Effect, target: Option<&str>) -> &'static str {
    let is_url = target.is_some_and(|t| {
        let t = t.to_ascii_lowercase();
        t.starts_with("http://") || t.starts_with("https://")
    });
    shared()
        .activity
        .rules
        .iter()
        .find(|r| r.effect.is_none_or(|e| e == effect) && (r.target_is.is_none() || is_url))
        .map_or("used", |r| r.kind.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_shared_example_is_a_known_event() {
        let types = &shared().types;
        assert_eq!(
            types.len(),
            14,
            "events.json and RunEvent list the same types"
        );
        for (name, info) in types {
            let event: RunEvent = serde_json::from_value(info["example"].clone())
                .unwrap_or_else(|e| panic!("{name}: {e}"));
            let back = serde_json::to_value(&event).unwrap();
            assert_eq!(back["type"], name.as_str());
            assert_eq!(back, info["example"], "{name} round-trips unchanged");
        }
    }

    #[test]
    fn every_shared_card_example_is_a_known_card() {
        let file: Value = serde_json::from_str(SHARED).unwrap();
        let kinds = file["cards"]["kinds"].as_object().unwrap();
        assert_eq!(kinds.len(), 6, "events.json and Card list the same kinds");
        for (name, info) in kinds {
            let card: Card = serde_json::from_value(info["example"].clone())
                .unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(
                serde_json::to_value(&card).unwrap(),
                info["example"],
                "{name}"
            );
        }
    }

    #[test]
    fn live_and_subject_rules_match_cloud() {
        assert!(is_ephemeral("model.delta"));
        assert!(!is_ephemeral("tool.end"));
        let args = serde_json::json!({ "limit": 5, "query": "d1 replicas" });
        assert_eq!(subject_of(&args).as_deref(), Some("d1 replicas"));
        assert_eq!(subject_of(&serde_json::json!({})), None);
    }

    #[test]
    fn step_kinds_match_cloud() {
        assert_eq!(step_kind(Effect::Web, Some("cloudflare d1")), "searched");
        assert_eq!(
            step_kind(Effect::Web, Some("https://blog.cloudflare.com/")),
            "read"
        );
        assert_eq!(step_kind(Effect::Private, Some("C:/notes/a.md")), "opened");
        assert_eq!(step_kind(Effect::Write, None), "changed");
        assert_eq!(step_kind(Effect::Outbound, Some("you")), "sent");
        assert_eq!(step_kind(Effect::Read, None), "used");
    }
}
