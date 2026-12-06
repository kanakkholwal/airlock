pub mod cloudflare;
pub mod error;
pub mod http;
pub mod manifest;
pub mod oauth;
pub mod retry;
pub mod secrets;
pub mod store;

use cloudflare::{Account, Cloudflare, RemoteModel};
use error::ConnectError;
use http::{ChatTarget, Secret};
use oauth::Credential;
use manifest::{Capability, ProviderDef};
use std::path::PathBuf;
use std::sync::Mutex;
use store::{Availability, CapabilityState, Connection};
use tauri::{AppHandle, Manager, State};

/// The person's linked accounts. Decision (architecture): providers are data
/// (`catalog/providers.json`); code exists per protocol only. Commands stay thin and call this.
pub struct Connections {
    file: PathBuf,
    list: Mutex<Vec<Connection>>,
}

impl Connections {
    fn load(app: &AppHandle) -> Result<Self, ConnectError> {
        let dir = crate::portable::app_data_dir(app).map_err(|e| ConnectError::Store(e.to_string()))?;
        let file = store::path(&dir);
        let list = store::read(&file)?;
        Ok(Self {
            file,
            list: Mutex::new(list),
        })
    }

    fn snapshot(&self) -> Vec<Connection> {
        self.list.lock().map(|l| l.clone()).unwrap_or_default()
    }

    fn get(&self, id: &str) -> Result<Connection, ConnectError> {
        self.snapshot()
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| ConnectError::UnknownConnection(id.into()))
    }

    /// Adds or replaces by id, then saves. The file is written under the lock, so saves never
    /// interleave.
    fn upsert(&self, connection: Connection) -> Result<(), ConnectError> {
        let mut list = self
            .list
            .lock()
            .map_err(|_| ConnectError::Store("connection list is poisoned".into()))?;
        match list.iter_mut().find(|c| c.id == connection.id) {
            Some(existing) => *existing = connection,
            None => list.push(connection),
        }
        store::write(&self.file, &list)
    }

    fn remove(&self, id: &str) -> Result<(), ConnectError> {
        let mut list = self
            .list
            .lock()
            .map_err(|_| ConnectError::Store("connection list is poisoned".into()))?;
        list.retain(|c| c.id != id);
        store::write(&self.file, &list)
    }
}

pub fn manage(app: &AppHandle) {
    match Connections::load(app) {
        Ok(c) => {
            app.manage(c);
        }
        Err(e) => {
            // A broken file must not be overwritten by an empty list, so nothing is managed and
            // every connection command reports the problem.
            log::error!("Connections unavailable: {e}");
        }
    }
}

fn provider(id: &str) -> Result<&'static ProviderDef, ConnectError> {
    manifest::find(id).ok_or_else(|| ConnectError::Invalid(format!("Unknown provider {id}")))
}

fn account_of(connection: &Connection) -> Result<&str, ConnectError> {
    connection
        .account_id
        .as_deref()
        .ok_or_else(|| ConnectError::Invalid("This connection has no account".into()))
}

fn now_ms() -> f64 {
    chrono::Utc::now().timestamp_millis() as f64
}

fn new_id(provider: &str) -> String {
    format!("{provider}-{:08x}", rand::random::<u32>())
}

/// Checks what the key can do. Chat is checked by listing models (free); page reading is not
/// checked, because rendering a page uses the person's browser time.
async fn probe(def: &ProviderDef, api: &Cloudflare<'_>, account_id: &str) -> Vec<CapabilityState> {
    let mut states = Vec::with_capacity(def.capabilities.len());
    for &capability in &def.capabilities {
        let availability = match capability {
            Capability::Chat => match api.models(account_id).await {
                Ok(_) => Availability::Ready,
                Err(e) => Availability::from_error(&e),
            },
            Capability::PageReader => Availability::Untested,
        };
        states.push(CapabilityState {
            capability,
            availability,
        });
    }
    states
}

/// Picks the account: the one asked for, or the only one the key can see.
fn choose_account(accounts: &[Account], wanted: Option<&str>) -> Result<Account, ConnectError> {
    if let Some(id) = wanted {
        return Ok(accounts
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .unwrap_or_else(|| Account {
                id: id.into(),
                name: "Cloudflare account".into(),
            }));
    }
    match accounts {
        [only] => Ok(only.clone()),
        [] => Err(ConnectError::Invalid(
            "This key cannot list accounts. Paste the account ID from the Cloudflare dashboard.".into(),
        )),
        _ => Err(ConnectError::Invalid(
            "This key reaches several accounts. Choose one.".into(),
        )),
    }
}

async fn add_cloudflare(
    connections: &Connections,
    token: Secret,
    account_id: Option<String>,
) -> Result<Connection, ConnectError> {
    let def = provider("cloudflare")?;
    let api = Cloudflare::new(def, token.clone());
    api.verify(account_id.as_deref()).await?;
    let accounts = api.accounts().await.unwrap_or_default();
    let account = choose_account(&accounts, account_id.as_deref())?;
    let credential = Credential::ApiToken {
        token: token.expose().to_owned(),
    };
    save_new(connections, def, &api, &credential, account).await
}

/// Probes the account, then saves the connection and its credential together.
async fn save_new(
    connections: &Connections,
    def: &ProviderDef,
    api: &Cloudflare<'_>,
    credential: &Credential,
    account: Account,
) -> Result<Connection, ConnectError> {
    let connection = Connection {
        id: new_id(&def.id),
        provider: def.id.clone(),
        label: account.name,
        capabilities: probe(def, api, &account.id).await,
        account_id: Some(account.id),
        created_ms: now_ms(),
    };
    secrets::put(&connection.id, credential)?;
    if let Err(e) = connections.upsert(connection.clone()) {
        // Do not leave a key behind for a connection that was never saved.
        let _ = secrets::delete(&connection.id);
        return Err(e);
    }
    Ok(connection)
}

/// Signs in through the browser. The provider's consent screen is where the person picks the
/// account, so the first account the grant reaches is used.
async fn sign_in(
    app: &AppHandle,
    connections: &Connections,
    provider_id: &str,
) -> Result<Connection, ConnectError> {
    use tauri_plugin_opener::OpenerExt;
    let def = provider(provider_id)?;
    let credential = oauth::sign_in(def, now_ms() as i64, |url| {
        app.opener()
            .open_url(url, None::<&str>)
            .map_err(|e| format!("Could not open the browser: {e}"))
    })
    .await?;
    let api = Cloudflare::new(def, credential.bearer());
    let account = api
        .accounts()
        .await?
        .into_iter()
        .next()
        .ok_or_else(|| ConnectError::Invalid("The sign-in did not grant any account.".into()))?;
    save_new(connections, def, &api, &credential, account).await
}

/// The client for a saved connection. An OAuth token close to expiry is refreshed first and the
/// new one saved, since providers may rotate the refresh token.
async fn client_for(
    connection: &Connection,
) -> Result<(&'static ProviderDef, Secret), ConnectError> {
    let def = provider(&connection.provider)?;
    let mut credential = secrets::get(&connection.id)?;
    let now = now_ms() as i64;
    if credential.needs_refresh(now) {
        credential = oauth::refresh(def, &credential, now).await?;
        secrets::put(&connection.id, &credential)?;
    }
    Ok((def, credential.bearer()))
}

/// A model on a linked account, as the chat picker sends it.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ModelRef {
    pub connection_id: String,
    pub model: String,
}

/// Streams from a provider model, for the chat and agent paths.
pub async fn chat_target(app: &AppHandle, model: &ModelRef) -> Result<ChatTarget, String> {
    let state = connections(app)?;
    let run = async {
        let connection = state.get(&model.connection_id)?;
        let (def, token) = client_for(&connection).await?;
        Cloudflare::new(def, token).chat_target(account_of(&connection)?, &model.model)
    };
    run.await.map_err(|e: ConnectError| e.to_string())
}

fn connections<'a>(app: &'a AppHandle) -> Result<State<'a, Connections>, String> {
    app.try_state::<Connections>()
        .ok_or_else(|| "Connections could not be loaded; see the log.".to_string())
}

// --- Commands ---

#[tauri::command]
#[specta::specta]
pub fn connection_providers() -> Vec<ProviderDef> {
    manifest::all().to_vec()
}

#[tauri::command]
#[specta::specta]
pub fn connection_list(app: AppHandle) -> Result<Vec<Connection>, String> {
    Ok(connections(&app)?.snapshot())
}

#[tauri::command]
#[specta::specta]
pub async fn connection_add_cloudflare(
    app: AppHandle,
    token: String,
    account_id: Option<String>,
) -> Result<Connection, String> {
    let token = token.trim();
    if token.is_empty() {
        return Err("Paste an API token".into());
    }
    let account_id = account_id.map(|a| a.trim().to_string()).filter(|a| !a.is_empty());
    add_cloudflare(&*connections(&app)?, Secret::new(token), account_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn connection_probe(app: AppHandle, id: String) -> Result<Connection, String> {
    let state = connections(&app)?;
    let run = async {
        let mut connection = state.get(&id)?;
        let (def, token) = client_for(&connection).await?;
        let api = Cloudflare::new(def, token);
        connection.capabilities = probe(def, &api, account_of(&connection)?).await;
        state.upsert(connection.clone())?;
        Ok::<_, ConnectError>(connection)
    };
    run.await.map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn connection_sign_in(app: AppHandle, provider: String) -> Result<Connection, String> {
    sign_in(&app, &*connections(&app)?, &provider)
        .await
        .map_err(|e| {
            log::warn!("Sign-in with {provider} failed: {e:?}");
            e.to_string()
        })
}

#[tauri::command]
#[specta::specta]
pub async fn connection_remove(app: AppHandle, id: String) -> Result<(), String> {
    let state = connections(&app)?;
    // Ask the provider to drop the grant first; a failure there must not block removal.
    if let (Ok(connection), Ok(credential)) = (state.get(&id), secrets::get(&id)) {
        if let Ok(def) = provider(&connection.provider) {
            oauth::revoke(def, &credential).await;
        }
    }
    state.remove(&id).map_err(|e| e.to_string())?;
    secrets::delete(&id).map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn connection_models(app: AppHandle, id: String) -> Result<Vec<RemoteModel>, String> {
    let state = connections(&app)?;
    let run = async {
        let connection = state.get(&id)?;
        let (def, token) = client_for(&connection).await?;
        Cloudflare::new(def, token).models(account_of(&connection)?).await
    };
    run.await.map_err(|e| e.to_string())
}

/// Only http and https addresses, so a step can never point a provider at a local file.
pub fn web_url(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|_| "That is not a web address".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http and https pages can be read".into());
    }
    Ok(parsed)
}

#[tauri::command]
#[specta::specta]
pub async fn connection_read_page(app: AppHandle, id: String, url: String) -> Result<String, String> {
    read_page(&app, &id, &url).await
}

/// A web page as markdown through a linked account. The first real use records whether page
/// reading works on that key.
pub async fn read_page(app: &AppHandle, id: &str, url: &str) -> Result<String, String> {
    let parsed = web_url(url)?;
    let state = connections(app)?;
    let run = async {
        let mut connection = state.get(id)?;
        let (def, token) = client_for(&connection).await?;
        let result = Cloudflare::new(def, token)
            .read_page(account_of(&connection)?, parsed.as_str())
            .await;
        let availability = match &result {
            Ok(_) => Availability::Ready,
            Err(e) => Availability::from_error(e),
        };
        if let Some(c) = connection
            .capabilities
            .iter_mut()
            .find(|c| c.capability == Capability::PageReader)
        {
            if c.availability != availability {
                c.availability = availability;
                state.upsert(connection.clone())?;
            }
        }
        result
    };
    run.await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn account(id: &str) -> Account {
        Account {
            id: id.into(),
            name: id.to_uppercase(),
        }
    }

    #[test]
    fn the_only_account_is_chosen() {
        assert_eq!(choose_account(&[account("a")], None).ok(), Some(account("a")));
    }

    #[test]
    fn several_accounts_need_a_choice() {
        assert!(choose_account(&[account("a"), account("b")], None).is_err());
    }

    #[test]
    fn a_named_account_is_used_even_when_unlisted() {
        assert_eq!(choose_account(&[], Some("z")).map(|a| a.id).ok(), Some("z".into()));
    }
}
