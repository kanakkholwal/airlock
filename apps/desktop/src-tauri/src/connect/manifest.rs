use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::OnceLock;

/// What a connection can do for the app. The registry enables features from these.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Capability {
    Chat,
    PageReader,
}

/// What a model is for. Pickers and features filter the model store by this.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ModelKind {
    Chat,
    /// Text to speech.
    Speech,
    /// Speech to text.
    Transcription,
    Image,
    /// Describes or reads images.
    Vision,
    Embedding,
    Translation,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum AuthKind {
    ApiToken,
}

/// One provider from `catalog/providers.json`. URL templates take `{api}` and `{account_id}`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProviderDef {
    pub id: String,
    pub name: String,
    pub auth: AuthKind,
    pub api: String,
    #[serde(default)]
    pub chat_base: Option<String>,
    #[serde(default)]
    pub page_markdown: Option<String>,
    /// Where the person creates a key.
    #[serde(default)]
    pub token_url: Option<String>,
    /// Permission names the key needs, shown when asking for it.
    #[serde(default)]
    pub permissions: Vec<String>,
    pub capabilities: Vec<Capability>,
    /// Sent as `max_tokens` when a request sets none; some APIs default to a few hundred.
    #[serde(default)]
    pub max_output_tokens: Option<u32>,
    /// Models filed under text generation that are not chat models, such as safety classifiers.
    #[serde(default)]
    pub not_chat: Vec<String>,
    /// Browser sign-in, when the provider offers it.
    #[serde(default)]
    pub oauth: Option<OAuthDef>,
    /// Models the provider only serves on a paid plan.
    #[serde(default)]
    pub paid_models: Vec<String>,
}

/// OAuth authorization code with PKCE and no client secret, as desktop apps use.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct OAuthDef {
    /// Name of the env var holding the client id. The id itself never lives in the catalog.
    #[serde(default)]
    pub client_id_env: String,
    /// Filled from `client_id_env` at load. Empty hides sign-in and API tokens are used.
    #[serde(default)]
    pub client_id: String,
    pub authorize_url: String,
    pub token_url: String,
    #[serde(default)]
    pub revoke_url: Option<String>,
    pub scopes: Vec<String>,
    /// The loopback port registered as the redirect address.
    pub redirect_port: u16,
}

impl ProviderDef {
    pub fn fill(&self, template: &str, account_id: &str) -> String {
        template
            .replace("{api}", self.api.trim_end_matches('/'))
            .replace("{account_id}", account_id)
    }

    pub fn needs_paid(&self, model: &str) -> bool {
        self.paid_models.iter().any(|m| m == model)
    }
}

const BUNDLED: &str = include_str!("../../../../../packages/catalog/providers.json");

/// Values baked at build time from `apps/desktop/.env` (see build.rs). `option_env!` needs literal names.
const BAKED_ENV: &[(&str, Option<&str>)] = &[
    (
        "AIRLOCK_CLOUDFLARE_CLIENT_ID",
        option_env!("AIRLOCK_CLOUDFLARE_CLIENT_ID"),
    ),
    (
        "AIRLOCK_CONTEXT_DEV_CLIENT_ID",
        option_env!("AIRLOCK_CONTEXT_DEV_CLIENT_ID"),
    ),
];

/// Runtime env wins so a dev can override; the baked value is what shipped builds use.
pub(crate) fn client_id_from_env(name: &str) -> String {
    if name.is_empty() {
        return String::new();
    }
    std::env::var(name)
        .ok()
        .or_else(|| {
            BAKED_ENV
                .iter()
                .find(|(n, _)| *n == name)
                .and_then(|(_, v)| v.map(str::to_string))
        })
        .map(|v| v.trim().to_string())
        .unwrap_or_default()
}

fn def_id(p: &ProviderDef) -> &str {
    &p.id
}

pub fn all() -> &'static [ProviderDef] {
    static ALL: OnceLock<&'static [ProviderDef]> = OnceLock::new();
    ALL.get_or_init(|| {
        let mut defs = crate::data::load("providers", BUNDLED, def_id);
        for def in &mut defs {
            if let Some(oauth) = def.oauth.as_mut() {
                oauth.client_id = client_id_from_env(&oauth.client_id_env);
            }
        }
        crate::data::leak_slice(defs)
    })
}

pub fn find(id: &str) -> Option<&'static ProviderDef> {
    all().iter().find(|p| p.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloudflare_is_bundled_with_chat() {
        assert!(find("cloudflare").is_some_and(|p| p.capabilities.contains(&Capability::Chat)));
    }

    #[test]
    fn templates_fill_the_api_and_account() {
        let p = find("cloudflare").expect("bundled");
        let base = p.fill(p.chat_base.as_deref().expect("chat base"), "abc");
        assert_eq!(
            base,
            "https://api.cloudflare.com/client/v4/accounts/abc/ai/v1"
        );
    }

    #[test]
    fn listed_models_need_a_paid_plan() {
        let p = find("cloudflare").expect("bundled");
        assert!(p.needs_paid("@cf/zai-org/glm-5.3"));
    }
}
