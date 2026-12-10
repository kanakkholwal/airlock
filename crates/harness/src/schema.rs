//! JSON Schema checks for the shared schemas (plugin settings, tool arguments), matching what
//! zod does in apps/cloud: defaults are filled in and numbers sent as strings are coerced first.

use serde_json::{Map, Value};

/// Fills `default`s and turns numeric strings into numbers where the schema wants a number, the way
/// zod's `.default()` and `z.coerce.number()` do. Walks object properties and array items.
pub fn prepare(schema: &Value, value: Value) -> Value {
    match value {
        Value::Object(mut map) => {
            if let Some(props) = schema["properties"].as_object() {
                for (key, prop) in props {
                    match map.remove(key) {
                        Some(v) => {
                            map.insert(key.clone(), prepare(prop, v));
                        }
                        None => {
                            if let Some(d) = prop.get("default") {
                                map.insert(key.clone(), d.clone());
                            }
                        }
                    }
                }
            }
            Value::Object(map)
        }
        Value::Array(items) => Value::Array(
            items
                .into_iter()
                .map(|v| prepare(&schema["items"], v))
                .collect(),
        ),
        Value::String(s) if wants_number(schema) => coerce_number(&s).unwrap_or(Value::String(s)),
        other => other,
    }
}

fn wants_number(schema: &Value) -> bool {
    matches!(schema["type"].as_str(), Some("integer" | "number"))
}

fn coerce_number(s: &str) -> Option<Value> {
    let t = s.trim();
    if let Ok(i) = t.parse::<i64>() {
        return Some(Value::from(i));
    }
    t.parse::<f64>()
        .ok()
        .and_then(serde_json::Number::from_f64)
        .map(Value::Number)
}

/// Every way `value` breaks `schema`, as `path: message` lines; empty when it is valid.
pub fn problems(schema: &Value, value: &Value) -> Vec<String> {
    let validator = match jsonschema::validator_for(schema) {
        Ok(v) => v,
        Err(e) => return vec![format!("the schema itself is invalid: {e}")],
    };
    validator
        .iter_errors(value)
        .map(|e| {
            let path = e.instance_path().to_string();
            if path.is_empty() {
                e.to_string()
            } else {
                format!("{path}: {e}")
            }
        })
        .collect()
}

/// `prepare`, then check: the value to use, or why it cannot be used.
pub fn check(schema: &Value, value: Value) -> Result<Value, Vec<String>> {
    let value = prepare(schema, value);
    let found = problems(schema, &value);
    if found.is_empty() {
        Ok(value)
    } else {
        Err(found)
    }
}

/// An empty object, the value a missing settings entry stands for.
pub fn empty() -> Value {
    Value::Object(Map::new())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fills_defaults_and_coerces_numbers_like_zod() {
        let schema = json!({
            "type": "object",
            "properties": {
                "limit": { "type": "integer", "minimum": 1, "maximum": 10, "default": 5 },
                "tags": { "type": "array", "items": { "type": "number" } }
            },
            "required": ["limit"],
            "additionalProperties": false
        });
        assert_eq!(check(&schema, empty()), Ok(json!({ "limit": 5 })));
        assert_eq!(
            check(&schema, json!({ "limit": "7", "tags": ["1.5", 2] })),
            Ok(json!({ "limit": 7, "tags": [1.5, 2] }))
        );
        let err = check(&schema, json!({ "limit": 50, "extra": true })).unwrap_err();
        assert_eq!(err.len(), 2, "{err:?}");
        assert!(err.iter().any(|e| e.starts_with("/limit")));
        assert_eq!(
            check(&schema, json!({ "limit": "many" }))
                .unwrap_err()
                .len(),
            1
        );
    }

    #[test]
    fn reports_a_broken_schema_instead_of_panicking() {
        let found = problems(&json!({ "type": 12 }), &json!({}));
        assert!(found[0].starts_with("the schema itself is invalid"));
    }
}
