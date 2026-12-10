//! Usage counting rules from `packages/catalog/harness/usage.json`, shared with `apps/cloud`:
//! tokens a local model handled are priced at a baseline cloud model to show what was saved.

use serde::Deserialize;
use serde_json::Value;
use std::sync::OnceLock;

const SHARED: &str = include_str!("../../../packages/catalog/harness/usage.json");
const MODELS: &str = include_str!("../../../packages/catalog/models.json");

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Price {
    pub in_per_mtok: f64,
    pub out_per_mtok: f64,
}

struct Baseline {
    model: String,
    price: Price,
}

fn baseline() -> &'static Baseline {
    static BASELINE: OnceLock<Baseline> = OnceLock::new();
    BASELINE.get_or_init(|| {
        let usage: Value = serde_json::from_str(SHARED).expect("usage.json is valid");
        let model = usage["savings"]["baseline"]
            .as_str()
            .expect("a baseline model")
            .to_owned();
        let catalog: Value = serde_json::from_str(MODELS).expect("models.json is valid");
        let entry = catalog["items"]
            .as_array()
            .and_then(|items| items.iter().find(|m| m["ref"] == model.as_str()))
            .expect("the baseline is in models.json");
        let price =
            serde_json::from_value(entry["price"].clone()).expect("the baseline has a price");
        Baseline { model, price }
    })
}

/// The cloud model local savings are priced against.
pub fn savings_baseline() -> &'static str {
    &baseline().model
}

/// What `input` and `output` tokens would have cost on the baseline; zero for cloud calls.
pub fn saved_usd(local: bool, input: u64, output: u64) -> f64 {
    if !local {
        return 0.0;
    }
    let p = baseline().price;
    (input as f64 * p.in_per_mtok + output as f64 * p.out_per_mtok) / 1_000_000.0
}

/// A cloud model's price from models.json, by catalog ref (`workers-ai:@cf/x`) or bare id (`@cf/x`).
pub fn price_for(model: &str) -> Option<Price> {
    let catalog: Value = serde_json::from_str(MODELS).ok()?;
    catalog["items"].as_array()?.iter().find_map(|m| {
        let r = m["ref"].as_str()?;
        let matches = r == model || r.split_once(':').is_some_and(|(_, id)| id == model);
        if matches {
            serde_json::from_value(m["price"].clone()).ok()
        } else {
            None
        }
    })
}

/// The model's display name from models.json, when it is a catalog model.
pub fn model_name(model: &str) -> Option<String> {
    let catalog: Value = serde_json::from_str(MODELS).ok()?;
    catalog["items"].as_array()?.iter().find_map(|m| {
        let r = m["ref"].as_str()?;
        (r == model || r.split_once(':').is_some_and(|(_, id)| id == model))
            .then(|| m["name"].as_str().unwrap_or(r).to_owned())
    })
}

/// What a call cost: local calls are free; an unknown cloud model counts as free too, since a
/// guessed price would be worse than none.
pub fn cost_usd(local: bool, model: &str, input: u64, output: u64) -> f64 {
    if local {
        return 0.0;
    }
    price_for(model).map_or(0.0, |p| {
        (input as f64 * p.in_per_mtok + output as f64 * p.out_per_mtok) / 1_000_000.0
    })
}

/// One day's totals for one agent on one model, the unit the ledger and telemetry use. Same as
/// `UsageRow` in apps/cloud/src/harness/usage.ts.
#[derive(Debug, Clone, PartialEq, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageRow {
    pub day: String,
    pub agent: String,
    pub model: String,
    pub local: bool,
    pub calls: u64,
    pub input: u64,
    pub output: u64,
    pub cached_input: u64,
    pub reasoning: u64,
    pub cost_usd: f64,
    pub saved_usd: f64,
}

#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageTotals {
    pub calls: u64,
    pub input: u64,
    pub output: u64,
    pub cost_usd: f64,
    pub saved_usd: f64,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayTotals {
    pub day: String,
    #[serde(flatten)]
    pub totals: UsageTotals,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelTotals {
    pub model: String,
    pub local: bool,
    #[serde(flatten)]
    pub totals: UsageTotals,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentTotals {
    pub agent: String,
    #[serde(flatten)]
    pub totals: UsageTotals,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct BaselineInfo {
    #[serde(rename = "ref")]
    pub model: String,
    pub name: String,
}

/// Totals since a day, in the same JSON shape as cloud's `GET /api/usage`.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct UsageSummary {
    pub since: String,
    pub totals: UsageTotals,
    pub days: Vec<DayTotals>,
    pub models: Vec<ModelTotals>,
    pub agents: Vec<AgentTotals>,
    pub baseline: Option<BaselineInfo>,
}

pub fn baseline_info() -> Option<BaselineInfo> {
    let model = savings_baseline().to_owned();
    model_name(&model).map(|name| BaselineInfo { model, name })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Case {
        local: bool,
        input: u64,
        output: u64,
        saved_usd: f64,
    }

    #[test]
    fn savings_match_the_shared_cases() {
        let file: Value = serde_json::from_str(SHARED).unwrap();
        let cases: Vec<Case> = serde_json::from_value(file["cases"].clone()).unwrap();
        assert!(!cases.is_empty());
        for c in cases {
            assert!((saved_usd(c.local, c.input, c.output) - c.saved_usd).abs() < 1e-9);
        }
        assert!(savings_baseline().starts_with("workers-ai:"));
    }

    #[test]
    fn prices_come_from_the_catalog_by_ref_or_bare_id() {
        let by_ref = price_for(savings_baseline()).unwrap();
        let bare = savings_baseline().split_once(':').unwrap().1;
        assert_eq!(price_for(bare), Some(by_ref));
        assert_eq!(price_for("@cf/not/a-model"), None);
        let cost = cost_usd(false, bare, 1_000_000, 500_000);
        assert!((cost - 0.6285).abs() < 1e-9, "{cost}");
        assert_eq!(cost_usd(true, bare, 1_000_000, 500_000), 0.0);
        assert!(baseline_info().is_some());
    }
}
