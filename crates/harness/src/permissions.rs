//! Judges a tool call before it runs. Port of `apps/cloud/src/harness/permissions.ts`; both read
//! the matrix and the test cases from `packages/catalog/harness/permissions.json`.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::OnceLock;

const SHARED: &str = include_str!("../../../packages/catalog/harness/permissions.json");

/// How much an agent may do without asking. Chosen per agent by the person.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Level {
    ReadOnly,
    Basic,
    Auto,
    Full,
}

/// What a tool does to the world. Every tool declares one; the level decides what each means.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Effect {
    Read,
    Web,
    Spend,
    Write,
    Outbound,
    /// Reads the person's private data on this computer. Asks at every level.
    Private,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Allow,
    Ask,
    Deny,
}

/// Sites an agent may visit or must avoid. Subdomains match.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct WebRules {
    #[serde(default)]
    pub allow: Vec<String>,
    #[serde(default)]
    pub block: Vec<String>,
}

/// What a call touches, for checks that depend on its arguments.
#[derive(Debug, Clone, Default)]
pub struct Target {
    pub url: Option<String>,
    pub recipient: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Verdict {
    pub kind: Kind,
    /// Which rule decided, for the audit log: `level:basic`, `tool-setting`, `web.block`, ...
    pub rule: String,
    pub reason: String,
    /// The site or recipient the call reaches, when it has one.
    pub target: Option<String>,
}

pub struct PolicyInput<'a> {
    pub level: Level,
    pub effect: Effect,
    /// The agent's per-tool setting, if any.
    pub setting: Option<Kind>,
    pub web: &'a WebRules,
    pub target: &'a Target,
}

#[derive(Deserialize)]
struct Shared {
    matrix: HashMap<Level, HashMap<Effect, Kind>>,
    capped: Capped,
}

#[derive(Deserialize)]
struct Capped {
    effects: Vec<Effect>,
}

fn shared() -> &'static Shared {
    static SHARED_RULES: OnceLock<Shared> = OnceLock::new();
    // The file is compiled in and covered by tests, so a bad edit fails the build's tests, not a run.
    SHARED_RULES.get_or_init(|| serde_json::from_str(SHARED).expect("permissions.json is valid"))
}

fn matrix() -> &'static HashMap<Level, HashMap<Effect, Kind>> {
    &shared().matrix
}

/// Sending and private reads stay with the person: no setting loosens them, and helpers that
/// cannot ask never run them.
pub fn is_capped(effect: Effect) -> bool {
    shared().capped.effects.contains(&effect)
}

fn level_name(level: Level) -> &'static str {
    match level {
        Level::ReadOnly => "read-only",
        Level::Basic => "basic",
        Level::Auto => "auto",
        Level::Full => "full",
    }
}

fn effect_name(effect: Effect) -> &'static str {
    match effect {
        Effect::Read => "read",
        Effect::Web => "web",
        Effect::Spend => "spend",
        Effect::Write => "write",
        Effect::Outbound => "outbound",
        Effect::Private => "private",
    }
}

fn on_list(host: &str, list: &[String]) -> bool {
    list.iter().any(|d| {
        let d = d.to_lowercase();
        host == d || host.ends_with(&format!(".{d}"))
    })
}

/// Same rule as cloud: settings tighten anything and loosen anything but sending (only the `full`
/// level lets an outbound tool run unasked). Site rules only tighten.
pub fn judge(input: &PolicyInput) -> Verdict {
    let (level, effect) = (level_name(input.level), effect_name(input.effect));
    let base = matrix()[&input.level][&input.effect];
    let reason = match base {
        Kind::Allow => format!("At \"{level}\", {effect} tools run without asking."),
        Kind::Ask => format!("At \"{level}\", {effect} tools need your approval."),
        Kind::Deny => format!("At \"{level}\", {effect} tools are not allowed."),
    };
    let mut verdict = Verdict {
        kind: base,
        rule: format!("level:{level}"),
        reason,
        target: None,
    };
    if let Some(setting) = input.setting.filter(|s| *s != base) {
        let loosens = setting < base;
        let capped = base == Kind::Deny || is_capped(input.effect);
        if !loosens || !capped {
            verdict = Verdict {
                kind: setting,
                rule: "tool-setting".into(),
                reason: format!(
                    "This agent's setting for the tool is \"{}\".",
                    kind_name(setting)
                ),
                target: None,
            };
        }
    }
    let host = input
        .target
        .url
        .as_deref()
        .and_then(|u| url::Url::parse(u).ok())
        .and_then(|u| u.host_str().map(str::to_lowercase));
    let tighten = |now: Verdict, next: Verdict| if next.kind > now.kind { next } else { now };
    if let Some(host) = &host {
        if on_list(host, &input.web.block) {
            let next = Verdict {
                kind: Kind::Deny,
                rule: "web.block".into(),
                reason: format!("{host} is blocked for this agent."),
                target: None,
            };
            verdict = tighten(verdict, next);
        } else if !input.web.allow.is_empty() && !on_list(host, &input.web.allow) {
            let next = Verdict {
                kind: Kind::Ask,
                rule: "web.allow".into(),
                reason: format!("{host} is not on this agent's list of sites."),
                target: None,
            };
            verdict = tighten(verdict, next);
        }
    }
    verdict.target = host.or_else(|| input.target.recipient.clone());
    verdict
}

fn kind_name(kind: Kind) -> &'static str {
    match kind {
        Kind::Allow => "allow",
        Kind::Ask => "ask",
        Kind::Deny => "deny",
    }
}

/// MCP's tool hints, as servers send them. All optional and only advisory.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolHints {
    pub read_only_hint: Option<bool>,
    pub destructive_hint: Option<bool>,
    pub open_world_hint: Option<bool>,
}

/// Read-only stays `read` (`web` when it reaches the open world); one that stays inside its own
/// system is `write`; anything else, including no hints, is treated as sending something out.
pub fn effect_from_hints(hints: &ToolHints) -> Effect {
    if hints.read_only_hint == Some(true) {
        return if hints.open_world_hint == Some(true) {
            Effect::Web
        } else {
            Effect::Read
        };
    }
    if hints.open_world_hint == Some(false) {
        return Effect::Write;
    }
    Effect::Outbound
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Deserialize)]
    struct Case {
        level: Level,
        effect: Effect,
        setting: Option<Kind>,
        url: Option<String>,
        recipient: Option<String>,
        #[serde(default)]
        allow: Vec<String>,
        #[serde(default)]
        block: Vec<String>,
        expect: Kind,
        rule: String,
        target: Option<String>,
    }

    #[derive(Deserialize)]
    struct HintCase {
        hints: ToolHints,
        effect: Effect,
    }

    #[derive(Deserialize)]
    struct Fixture {
        cases: Vec<Case>,
        hints: Vec<HintCase>,
    }

    #[test]
    fn shared_cases_match_cloud() {
        let fixture: Fixture = serde_json::from_str(SHARED).unwrap();
        assert!(!fixture.cases.is_empty());
        for (i, c) in fixture.cases.iter().enumerate() {
            let web = WebRules {
                allow: c.allow.clone(),
                block: c.block.clone(),
            };
            let target = Target {
                url: c.url.clone(),
                recipient: c.recipient.clone(),
            };
            let v = judge(&PolicyInput {
                level: c.level,
                effect: c.effect,
                setting: c.setting,
                web: &web,
                target: &target,
            });
            assert_eq!(
                (v.kind, v.rule.as_str(), v.target.as_deref()),
                (c.expect, c.rule.as_str(), c.target.as_deref()),
                "case {i}"
            );
        }
    }

    #[test]
    fn mcp_hints_match_cloud() {
        let fixture: Fixture = serde_json::from_str(SHARED).unwrap();
        for h in &fixture.hints {
            assert_eq!(effect_from_hints(&h.hints), h.effect);
        }
    }

    #[test]
    fn every_level_covers_every_effect() {
        for level in [Level::ReadOnly, Level::Basic, Level::Auto, Level::Full] {
            for effect in [
                Effect::Read,
                Effect::Web,
                Effect::Spend,
                Effect::Write,
                Effect::Outbound,
                Effect::Private,
            ] {
                assert!(
                    matrix()[&level].contains_key(&effect),
                    "{level:?} {effect:?}"
                );
            }
        }
    }
}
