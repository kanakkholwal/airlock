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
}
