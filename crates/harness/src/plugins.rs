//! Plugins: the built-in manifest from `packages/catalog/harness/plugins.json` (written from
//! apps/cloud's plugins) and a registry the desktop host plugs its own implementations into.

use crate::events::RunEvent;
use serde::Deserialize;
use serde_json::Value;
use std::sync::OnceLock;

const SHARED: &str = include_str!("../../../packages/catalog/harness/plugins.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Hook {
    BeforeTool,
    AfterTool,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub description: String,
    pub capabilities: Vec<String>,
    /// Names defined in tools.json.
    pub tools: Vec<String>,
    pub hooks: Vec<Hook>,
    /// Event types it observes; `*` for all.
    pub events: Vec<String>,
    /// JSON Schema of its per-agent settings (`spec.plugins[id]`).
    pub settings: Option<Value>,
}

#[derive(Deserialize)]
struct Shared {
    plugins: Vec<PluginManifest>,
}

pub fn shared_plugins() -> &'static [PluginManifest] {
    static PLUGINS: OnceLock<Vec<PluginManifest>> = OnceLock::new();
    PLUGINS.get_or_init(|| {
        serde_json::from_str::<Shared>(SHARED)
            .expect("plugins.json is valid")
            .plugins
    })
}

/// A host-side plugin. Observers see events and cannot change the run, as in apps/cloud.
pub trait Plugin: Send + Sync {
    fn id(&self) -> &str;
    /// Event types to receive; `None` for all.
    fn events(&self) -> Option<&[&'static str]> {
        Some(&[])
    }
    fn on_event(&self, _event: &RunEvent) {}
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum RegistryError {
    #[error("plugin \"{0}\" is registered twice")]
    Duplicate(String),
}

#[derive(Default)]
pub struct Registry {
    plugins: Vec<Box<dyn Plugin>>,
}

fn event_type(event: &RunEvent) -> String {
    serde_json::to_value(event)
        .ok()
        .and_then(|v| v["type"].as_str().map(str::to_owned))
        .unwrap_or_default()
}

impl Registry {
    pub fn register(&mut self, plugin: Box<dyn Plugin>) -> Result<(), RegistryError> {
        if self.plugins.iter().any(|p| p.id() == plugin.id()) {
            return Err(RegistryError::Duplicate(plugin.id().to_owned()));
        }
        self.plugins.push(plugin);
        Ok(())
    }

    /// Hands an event to every plugin that asked for its type.
    pub fn notify(&self, event: &RunEvent) {
        let kind = event_type(event);
        for p in &self.plugins {
            if p.events()
                .is_none_or(|types| types.contains(&kind.as_str()))
            {
                p.on_event(event);
            }
        }
    }

    /// The shared manifest for a registered plugin, when it is a built-in one.
    pub fn manifest(id: &str) -> Option<&'static PluginManifest> {
        shared_plugins().iter().find(|m| m.id == id)
    }
}

impl PluginManifest {
    /// An agent's settings for this plugin with defaults filled in, or why they are invalid. Same
    /// rules as `harness.settingsIssues` in apps/cloud; `None` means the agent set nothing.
    pub fn settings_for(&self, value: Option<&Value>) -> Result<Value, Vec<String>> {
        match (&self.settings, value) {
            (Some(schema), v) => {
                crate::schema::check(schema, v.cloned().unwrap_or_else(crate::schema::empty))
            }
            (None, None) => Ok(crate::schema::empty()),
            (None, Some(_)) => Err(vec![format!("plugin \"{}\" has no settings", self.id)]),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Usage;
    use crate::tools::shared_tool;
    use std::sync::{Arc, Mutex};

    #[test]
    fn every_manifest_tool_is_a_shared_tool() {
        let plugins = shared_plugins();
        assert!(!plugins.is_empty());
        for p in plugins {
            for t in &p.tools {
                assert!(shared_tool(t).is_some(), "{} lists unknown tool {t}", p.id);
            }
        }
        let browser = Registry::manifest("browser").expect("browser plugin");
        assert_eq!(browser.settings.as_ref().unwrap()["type"], "object");
    }

    #[test]
    fn settings_get_defaults_and_the_plugins_own_limits() {
        let browser = Registry::manifest("browser").unwrap();
        assert_eq!(
            browser.settings_for(None).unwrap(),
            serde_json::json!({ "searchResults": 5 })
        );
        let three = serde_json::json!({ "searchResults": 3 });
        assert_eq!(browser.settings_for(Some(&three)).unwrap(), three);
        assert!(browser
            .settings_for(Some(&serde_json::json!({ "searchResults": 0 })))
            .is_err());
        let ai = Registry::manifest("ai").unwrap();
        assert!(ai.settings_for(Some(&serde_json::json!({}))).is_err());
        assert!(ai.settings_for(None).is_ok());
    }

    struct Ends(Mutex<Vec<String>>);

    impl Plugin for Arc<Ends> {
        fn id(&self) -> &str {
            "ends"
        }
        fn events(&self) -> Option<&[&'static str]> {
            Some(&["run.end"])
        }
        fn on_event(&self, event: &RunEvent) {
            if let RunEvent::RunEnd { run_id, .. } = event {
                self.0.lock().unwrap().push(run_id.clone());
            }
        }
    }

    #[test]
    fn registry_routes_events_by_type_and_refuses_duplicates() {
        let ends = Arc::new(Ends(Mutex::new(vec![])));
        let mut registry = Registry::default();
        registry.register(Box::new(ends.clone())).unwrap();
        assert_eq!(
            registry.register(Box::new(ends.clone())),
            Err(RegistryError::Duplicate("ends".into()))
        );
        registry.notify(&RunEvent::ModelStart {
            run_id: "r".into(),
            model: "m".into(),
            attempt: 1,
            step: None,
        });
        registry.notify(&RunEvent::RunEnd {
            run_id: "r".into(),
            status: crate::store::RunStatus::Done,
            usage: Usage::default(),
            error: None,
        });
        assert_eq!(*ends.0.lock().unwrap(), ["r"]);
    }
}
