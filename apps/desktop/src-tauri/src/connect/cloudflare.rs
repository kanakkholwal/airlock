use super::error::{ConnectError, ErrorKind};
use super::http::{Auth, ChatTarget, Endpoint, Secret};
use super::manifest::{ModelKind, ProviderDef};

/// Models fetched per page, and pages read at most, so a huge catalog cannot stall the app.
const MODEL_PAGE: usize = 100;
const MAX_MODEL_PAGES: usize = 5;
use super::retry::RetryPolicy;
use reqwest::Method;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct Account {
    pub id: String,
    pub name: String,
}

/// A Workers AI model as the app shows it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct RemoteModel {
    pub id: String,
    pub description: String,
    /// What the model is for, from the provider's task name.
    pub kind: ModelKind,
    /// The provider's own task name, shown when `kind` is `other`.
    pub task: String,
    pub tools: bool,
    pub context_window: Option<u32>,
    pub needs_paid: bool,
}

/// Cloudflare's API wraps every answer in `{ success, result, errors }`.
#[derive(Deserialize)]
struct Envelope<T> {
    success: bool,
    result: Option<T>,
    #[serde(default)]
    errors: Vec<ApiMessage>,
}

#[derive(Deserialize)]
struct ApiMessage {
    message: String,
}

#[derive(Deserialize)]
struct RawModel {
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    task: Option<RawTask>,
    #[serde(default)]
    properties: Vec<RawProperty>,
}

#[derive(Deserialize)]
struct RawTask {
    name: String,
}

#[derive(Deserialize)]
struct RawProperty {
    property_id: String,
    value: Value,
}

/// Calls to one Cloudflare account API with one key.
pub struct Cloudflare<'a> {
    def: &'a ProviderDef,
    api: Endpoint,
    token: Secret,
}

impl<'a> Cloudflare<'a> {
    pub fn new(def: &'a ProviderDef, token: Secret) -> Self {
        let api = Endpoint::new(def.name.as_str(), def.api.as_str(), Auth::Bearer(token.clone()));
        Self { def, api, token }
    }

    async fn call<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<T, ConnectError> {
        let envelope: Envelope<T> = self
            .api
            .json(method, path, body, RetryPolicy::default())
            .await?;
        unwrap(envelope)
    }

    /// Checks the key. User keys and account keys verify at different paths.
    pub async fn verify(&self, account_id: Option<&str>) -> Result<(), ConnectError> {
        let user = self.call::<Value>(Method::GET, "user/tokens/verify", None).await;
        match (user, account_id) {
            (Ok(_), _) => Ok(()),
            (Err(e), Some(id)) if e.kind() == ErrorKind::Auth || e.kind() == ErrorKind::Denied => self
                .call::<Value>(Method::GET, &format!("accounts/{id}/tokens/verify"), None)
                .await
                .map(|_| ()),
            (Err(e), _) => Err(e),
        }
    }

    pub async fn accounts(&self) -> Result<Vec<Account>, ConnectError> {
        self.call(Method::GET, "accounts?per_page=50", None).await
    }

    /// Every model on the account, of every kind; the app filters by `kind` where it needs one.
    pub async fn models(&self, account_id: &str) -> Result<Vec<RemoteModel>, ConnectError> {
        let mut all = Vec::new();
        for page in 1..=MAX_MODEL_PAGES {
            let raw: Vec<RawModel> = self
                .call(
                    Method::GET,
                    &format!("accounts/{account_id}/ai/models/search?per_page={MODEL_PAGE}&page={page}"),
                    None,
                )
                .await?;
            let last = raw.len() < MODEL_PAGE;
            all.extend(raw.into_iter().map(|m| to_model(self.def, m)));
            if last {
                break;
            }
        }
        Ok(all)
    }

    /// A web page as markdown, rendered by Browser Run on the person's account.
    pub async fn read_page(&self, account_id: &str, url: &str) -> Result<String, ConnectError> {
        let template = self
            .def
            .page_markdown
            .as_deref()
            .ok_or_else(|| ConnectError::Invalid("This provider cannot read pages".into()))?;
        let full = self.def.fill(template, account_id);
        let path = full.strip_prefix(self.def.api.trim_end_matches('/')).unwrap_or(&full);
        self.call(Method::POST, path, Some(&json!({ "url": url }))).await
    }

    pub fn chat_target(&self, account_id: &str, model: &str) -> Result<ChatTarget, ConnectError> {
        let template = self
            .def
            .chat_base
            .as_deref()
            .ok_or_else(|| ConnectError::Invalid("This provider has no chat models".into()))?;
        Ok(ChatTarget {
            endpoint: Endpoint::new(
                self.def.name.as_str(),
                self.def.fill(template, account_id),
                Auth::Bearer(self.token.clone()),
            ),
            model: Some(model.into()),
            local: false,
            max_tokens: self.def.max_output_tokens,
        })
    }
}

fn unwrap<T>(envelope: Envelope<T>) -> Result<T, ConnectError> {
    match (envelope.success, envelope.result) {
        (true, Some(result)) => Ok(result),
        _ => {
            let message = envelope
                .errors
                .into_iter()
                .map(|e| e.message)
                .collect::<Vec<_>>()
                .join("; ");
            Err(ConnectError::Invalid(if message.is_empty() {
                "Cloudflare returned no result".into()
            } else {
                message
            }))
        }
    }
}

fn property<'a>(model: &'a RawModel, id: &str) -> Option<&'a Value> {
    model.properties.iter().find(|p| p.property_id == id).map(|p| &p.value)
}

/// Property values arrive as strings or numbers depending on the model.
/// Maps Cloudflare's task names to what the app does with a model.
pub fn kind_for_task(task: &str) -> ModelKind {
    match task {
        "Text Generation" => ModelKind::Chat,
        "Text-to-Speech" => ModelKind::Speech,
        "Automatic Speech Recognition" => ModelKind::Transcription,
        "Text-to-Image" => ModelKind::Image,
        "Image-to-Text" => ModelKind::Vision,
        "Text Embeddings" => ModelKind::Embedding,
        "Translation" => ModelKind::Translation,
        _ => ModelKind::Other,
    }
}

fn to_model(def: &ProviderDef, raw: RawModel) -> RemoteModel {
    let task = raw.task.as_ref().map(|t| t.name.clone()).unwrap_or_default();
    let truthy = |v: &Value| v.as_bool().unwrap_or_else(|| v.as_str() == Some("true"));
    let number = |v: &Value| {
        v.as_u64()
            .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
            .and_then(|n| u32::try_from(n).ok())
    };
    RemoteModel {
        tools: property(&raw, "function_calling").is_some_and(truthy),
        context_window: property(&raw, "context_window").and_then(number),
        needs_paid: def.needs_paid(&raw.name),
        kind: if def.not_chat.contains(&raw.name) {
            ModelKind::Other
        } else {
            kind_for_task(&task)
        },
        task,
        id: raw.name,
        description: raw.description,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::connect::manifest;

    fn def() -> &'static ProviderDef {
        manifest::find("cloudflare").expect("bundled")
    }

    fn parse(json: &str) -> RemoteModel {
        to_model(def(), serde_json::from_str(json).expect("model json"))
    }

    #[test]
    fn function_calling_as_a_string_means_tools() {
        let m = parse(r#"{"name":"@cf/a","properties":[{"property_id":"function_calling","value":"true"}]}"#);
        assert!(m.tools);
    }

    #[test]
    fn context_window_parses_from_a_string() {
        let m = parse(r#"{"name":"@cf/a","properties":[{"property_id":"context_window","value":"131072"}]}"#);
        assert_eq!(m.context_window, Some(131_072));
    }

    #[test]
    fn text_generation_models_are_chat_models() {
        let m = parse(r#"{"name":"@cf/a","task":{"name":"Text Generation"}}"#);
        assert_eq!(m.kind, ModelKind::Chat);
    }

    #[test]
    fn unknown_tasks_are_other() {
        assert_eq!(kind_for_task("Object Detection"), ModelKind::Other);
    }

    #[test]
    fn paid_models_are_flagged_from_the_manifest() {
        assert!(parse(r#"{"name":"@cf/zai-org/glm-5.3"}"#).needs_paid);
    }

    #[test]
    fn failed_envelopes_carry_cloudflare_messages() {
        let envelope: Envelope<Value> =
            serde_json::from_str(r#"{"success":false,"result":null,"errors":[{"code":1,"message":"bad"}]}"#)
                .expect("envelope");
        assert_eq!(unwrap(envelope).err().map(|e| e.to_string()), Some("bad".into()));
    }

    #[test]
    fn chat_targets_point_at_the_account() {
        let cf = Cloudflare::new(def(), Secret::new("k"));
        let target = cf.chat_target("abc", "@cf/a").expect("target");
        assert_eq!(target.endpoint.url("chat/completions"), "https://api.cloudflare.com/client/v4/accounts/abc/ai/v1/chat/completions");
    }
}
