//! Web search and page reading for the desktop agent: Firecrawl Local by default, or a linked
//! Cloudflare account or keyed provider (packages/catalog/harness/web-providers.json).
//! Decision (licence, user 2026-12-11): the desktop app is AGPL-3.0, so Firecrawl Local (AGPL) is
//! built in and serves on loopback inside this process; to drop it, remove the crate and `auto`.

use airlock_harness::web::{self as shared, HttpRequest, WebProvider};
use firecrawl_local::cloud::{Cloud, CloudMode, DEFAULT_API_URL};
use firecrawl_local::guard::NetworkPolicy;
use firecrawl_local::scrape::{BrowserMode, Engine, EngineConfig};
use firecrawl_local::serve::{serve_on, ServeConfig};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::sync::{oneshot, Mutex};
use tokio::task::JoinHandle;

const LOCAL: &str = "firecrawl-local";
const KEYRING_SERVICE: &str = "com.nexonauts.airlock";
const TIMEOUT: Duration = Duration::from_secs(30);

/// Which provider searches and which reads pages. `auto` reads with Firecrawl Local and searches
/// with the first search tool that has a key; `connection:<id>` reads through a linked
/// Cloudflare account; anything else is a provider id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct WebSettings {
    pub search: String,
    pub read: String,
}

impl Default for WebSettings {
    fn default() -> Self {
        Self {
            search: "auto".into(),
            read: "auto".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct ProviderInfo {
    pub id: String,
    pub name: String,
    pub note: String,
    pub signup: String,
    pub local: bool,
    pub keyless: bool,
    pub can_search: bool,
    pub can_read: bool,
    pub has_key: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct WebStatus {
    pub settings: WebSettings,
    pub providers: Vec<ProviderInfo>,
    /// Firecrawl Local is serving right now (it starts on the first web call).
    pub local_running: bool,
}

struct Running {
    task: JoinHandle<Result<(), String>>,
    stop: oneshot::Sender<()>,
    base: String,
    token: String,
}

/// The built-in Firecrawl Local server, once something needed it.
#[derive(Default)]
pub struct LocalServer(Mutex<Option<Running>>);

pub fn manage(app: &AppHandle) {
    app.manage(LocalServer::default());
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    crate::portable::app_data_dir(app)
        .ok()
        .map(|d| d.join("web.json"))
}

pub fn settings(app: &AppHandle) -> WebSettings {
    settings_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn key_entry(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("web:{id}")).map_err(|e| e.to_string())
}

fn key(id: &str) -> Option<String> {
    key_entry(id)
        .ok()?
        .get_password()
        .ok()
        .filter(|k| !k.is_empty())
}

impl LocalServer {
    /// The running server's address and token, starting it on first use.
    async fn ensure(&self) -> Result<(String, String), String> {
        let mut slot = self.0.lock().await;
        if let Some(r) = slot.as_ref() {
            if !r.task.is_finished() {
                return Ok((r.base.clone(), r.token.clone()));
            }
        }
        let engine = Engine::new(EngineConfig {
            policy: NetworkPolicy::PublicOnly,
            user_agent: None,
            browser: BrowserMode::Auto,
        })?;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| e.to_string())?;
        let addr = listener.local_addr().map_err(|e| e.to_string())?;
        // Decision (privacy): only search goes to Firecrawl's cloud; a page that blocks a local
        // read fails instead of being fetched by Firecrawl's servers.
        // Built explicitly so the person's FIRECRAWL_* variables and CLI login are not picked up.
        // Some networks get keyless search refused; a saved Firecrawl key fixes that.
        let cloud = Cloud::new(
            DEFAULT_API_URL.into(),
            key("firecrawl"),
            CloudMode::SearchOnly,
        );
        let token = crate::llm::engine::new_api_key();
        let cfg = ServeConfig {
            addr,
            token: Some(token.clone()),
            allowed_hosts: vec![],
            cloud,
            use_client_key: false,
        };
        let (stop, stopped) = oneshot::channel();
        let task = tokio::spawn(serve_on(listener, Arc::new(engine), cfg, async {
            let _ = stopped.await;
        }));
        let base = format!("http://{addr}");
        *slot = Some(Running {
            task,
            stop,
            base: base.clone(),
            token: token.clone(),
        });
        Ok((base, token))
    }

    /// Stops the server so the next call starts it with current settings (a new key).
    async fn restart(&self) {
        if let Some(r) = self.0.lock().await.take() {
            let _ = r.stop.send(());
        }
    }
}

async fn send(req: HttpRequest) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
    let mut builder = client.request(method, &req.url);
    for (k, v) in &req.headers {
        builder = builder.header(k, v);
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }
    let res = builder.send().await.map_err(|e| e.to_string())?;
    let status = res.status();
    let text = res.text().await.map_err(|e| e.to_string())?;
    if status.is_success() {
        Ok(text)
    } else {
        Err(format!(
            "HTTP {status}: {}",
            text.chars().take(200).collect::<String>()
        ))
    }
}

/// The provider, its key and its local address, for a setting of `auto` or a provider id.
async fn resolve(
    app: &AppHandle,
    choice: &str,
) -> Result<(&'static WebProvider, Option<String>, Option<String>), String> {
    let id = if choice == "auto" { LOCAL } else { choice };
    let p = shared::provider(id).ok_or_else(|| format!("Unknown web provider \"{id}\"."))?;
    if p.local {
        let (base, token) = app.state::<LocalServer>().ensure().await?;
        return Ok((p, Some(token), Some(base)));
    }
    Ok((p, key(&p.id), None))
}

/// Decision (product): Firecrawl Local only reads pages (its keyless search was refused too
/// often), so automatic search takes Firecrawl's cloud when it has a key, else the first other
/// search tool with one. With none, the model is told where to add a key.
fn auto_search() -> Result<&'static WebProvider, String> {
    let providers = shared::providers();
    let usable =
        |p: &&WebProvider| !p.local && p.search.is_some() && (p.keyless || key(&p.id).is_some());
    providers
        .iter()
        .filter(usable)
        .find(|p| p.id == "firecrawl")
        .or_else(|| providers.iter().find(usable))
        .ok_or_else(|| "Web search needs a search tool with a key. Add one in Settings > Connections > Web tools (Firecrawl has a free plan).".into())
}

/// Searches with the chosen provider; the text is what the model sees.
pub async fn search(app: &AppHandle, query: &str, limit: u32) -> Result<String, String> {
    let choice = settings(app).search;
    // Old settings may still name Firecrawl Local for search; it no longer searches.
    let (p, key, base) = if choice == "auto" || choice == LOCAL {
        let p = auto_search()?;
        (p, key(&p.id), None)
    } else {
        resolve(app, &choice).await?
    };
    if p.search.is_none() {
        return Err(format!(
            "{} cannot search. Pick another search tool in Settings.",
            p.name
        ));
    }
    let req = shared::search_request(p, query, limit, key.as_deref(), base.as_deref())
        .map_err(|e| e.to_string())?;
    let body = send(req)
        .await
        .map_err(|e| format!("{} search failed: {e}", p.name))?;
    let results = shared::parse_search(p, &body, limit as usize).map_err(|e| e.to_string())?;
    if results.is_empty() {
        return Ok(format!("{} found nothing for that search.", p.name));
    }
    Ok(shared::format_results(&p.name, &results))
}

/// Reads a public page with the chosen provider or a linked Cloudflare account.
pub async fn read(app: &AppHandle, url: &str) -> Result<String, String> {
    let choice = settings(app).read;
    if let Some(connection) = choice.strip_prefix("connection:") {
        let markdown = crate::connect::read_page(app, connection, url).await?;
        let page = shared::Page {
            url: url.into(),
            title: None,
            markdown,
        };
        return Ok(shared::format_page("Cloudflare Browser Run", &page));
    }
    let (p, key, base) = resolve(app, &choice).await?;
    let req =
        shared::read_request(p, url, key.as_deref(), base.as_deref()).map_err(|e| e.to_string())?;
    let body = send(req)
        .await
        .map_err(|e| format!("{} could not read the page: {e}", p.name))?;
    let page = shared::parse_read(p, url, &body).map_err(|e| e.to_string())?;
    Ok(shared::format_page(&p.name, &page))
}

#[tauri::command]
#[specta::specta]
pub async fn web_status(
    app: AppHandle,
    server: State<'_, LocalServer>,
) -> Result<WebStatus, String> {
    let running = server.0.lock().await.is_some();
    Ok(WebStatus {
        settings: settings(&app),
        providers: shared::providers()
            .iter()
            .map(|p| ProviderInfo {
                id: p.id.clone(),
                name: p.name.clone(),
                note: p.note.clone(),
                signup: p.signup.clone(),
                local: p.local,
                keyless: p.keyless,
                can_search: p.search.is_some(),
                can_read: p.read.is_some(),
                has_key: key(&p.id).is_some(),
            })
            .collect(),
        local_running: running,
    })
}

#[tauri::command]
#[specta::specta]
pub fn web_set_settings(app: AppHandle, settings: WebSettings) -> Result<WebSettings, String> {
    for choice in [&settings.search, &settings.read] {
        let known = choice == "auto"
            || choice.starts_with("connection:")
            || shared::provider(choice).is_some();
        if !known {
            return Err(format!("Unknown web provider \"{choice}\"."));
        }
    }
    let path = settings_path(&app).ok_or("No place to save settings.")?;
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())?;
    Ok(settings)
}

/// Saves a provider's API key in the OS key store; an empty key removes it.
#[tauri::command]
#[specta::specta]
pub async fn web_set_key(
    server: State<'_, LocalServer>,
    id: String,
    key: Option<String>,
) -> Result<(), String> {
    shared::provider(&id).ok_or("Unknown web provider.")?;
    let entry = key_entry(&id)?;
    match key.map(|k| k.trim().to_owned()).filter(|k| !k.is_empty()) {
        Some(k) => entry.set_password(&k).map_err(|e| e.to_string())?,
        None => {
            let _ = entry.delete_credential();
        }
    }
    // Firecrawl Local's search uses the Firecrawl key; restart it so the change applies.
    if id == "firecrawl" {
        server.restart().await;
    }
    Ok(())
}
