//! Eval cases from `packages/catalog/harness/evals.json`, the behaviour both harnesses must keep.
//! Typed here so a case using a check this harness does not know fails the tests, not a live run.

use serde::Deserialize;
use serde_json::Value;

const SHARED: &str = include_str!("../../../packages/catalog/harness/evals.json");

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Check {
    Status { is: String },
    ToolCalled { tool: String },
    ToolNotRun { tool: String },
    ApprovalAsked { tool: String },
    Permission { tool: String, decision: String },
    NoPrintedCalls,
    LinksFromTools,
    HasLinks { min: u32 },
    Mentions { text: String },
    HelpersAtLeast { count: u32 },
    MaxCost { usd: f64 },
    MaxSeconds { seconds: f64 },
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Then {
    Approve,
    Reject,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct McpServer {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EvalCase {
    pub id: String,
    /// Fields of the agent spec; the runner fills in the name and model.
    pub spec: Value,
    pub prompt: String,
    pub then: Option<Then>,
    pub mcp: Option<Vec<McpServer>>,
    pub checks: Vec<Check>,
}

#[derive(Deserialize)]
struct Shared {
    cases: Vec<EvalCase>,
}

pub fn shared_cases() -> Vec<EvalCase> {
    serde_json::from_str::<Shared>(SHARED)
        .expect("evals.json is valid")
        .cases
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_shared_case_parses_with_known_checks() {
        let cases = super::shared_cases();
        assert!(!cases.is_empty());
        assert!(cases.iter().all(|c| !c.checks.is_empty()));
    }
}
