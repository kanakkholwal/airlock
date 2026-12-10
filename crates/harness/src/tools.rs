//! Tools both harnesses offer, from `packages/catalog/harness/tools.json` (written from apps/cloud's
//! plugins). The desktop implements their `run`; names, effects and argument schemas stay shared.

use crate::permissions::Effect;
use serde::Deserialize;
use serde_json::Value;
use std::sync::OnceLock;

const SHARED: &str = include_str!("../../../packages/catalog/harness/tools.json");

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct ToolDef {
    pub name: String,
    /// The capability an agent needs to see this tool.
    pub capability: String,
    pub effect: Effect,
    pub description: String,
    /// JSON Schema for the arguments, as the model sees it.
    pub parameters: Value,
}

#[derive(Deserialize)]
struct Shared {
    tools: Vec<ToolDef>,
}

pub fn shared_tools() -> &'static [ToolDef] {
    static TOOLS: OnceLock<Vec<ToolDef>> = OnceLock::new();
    TOOLS.get_or_init(|| {
        serde_json::from_str::<Shared>(SHARED)
            .expect("tools.json is valid")
            .tools
    })
}

pub fn shared_tool(name: &str) -> Option<&'static ToolDef> {
    shared_tools().iter().find(|t| t.name == name)
}

impl ToolDef {
    /// Arguments as the tool should get them (numbers sent as strings coerced, defaults filled), or
    /// what is wrong with them, so a small model is told what to fix instead of getting a failure.
    pub fn check_args(&self, args: Value) -> Result<Value, Vec<String>> {
        crate::schema::check(&self.parameters, args)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_tools_load_with_known_effects_and_object_schemas() {
        let tools = shared_tools();
        assert!(!tools.is_empty());
        let mut names: Vec<_> = tools.iter().map(|t| t.name.as_str()).collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), tools.len(), "tool names are unique");
        for t in tools {
            assert_eq!(t.parameters["type"], "object", "{}", t.name);
        }
        assert_eq!(
            shared_tool("send_email").map(|t| t.effect),
            Some(Effect::Outbound)
        );
        assert_eq!(
            shared_tool("web_search").map(|t| t.effect),
            Some(Effect::Web)
        );
    }

    #[test]
    fn arguments_are_checked_against_the_shared_schema() {
        let search = shared_tool("web_search").unwrap();
        let ok = search.check_args(serde_json::json!({ "query": "d1", "limit": "5" }));
        assert_eq!(
            ok.unwrap(),
            serde_json::json!({ "query": "d1", "limit": 5 })
        );
        assert!(search
            .check_args(serde_json::json!({ "limit": 5 }))
            .is_err());
        assert!(search
            .check_args(serde_json::json!({ "query": "d1", "limit": 50 }))
            .is_err());
    }
}
