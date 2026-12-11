//! Web search and page reading for the desktop agent: Firecrawl Local by default, or a linked
//! Cloudflare account or keyed provider (packages/catalog/harness/web-providers.json).
//! Decision (licence): Firecrawl Local is AGPL-3.0, so it runs as its own process over HTTP and
//! is never linked into Airlock.

use airlock_harness::web::{self as shared, HttpRequest, WebProvider};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

const LOCAL: &str = "firecrawl-local";
const KEYRING_SERVICE: &str = "com.nexonauts.airlock";
const TIMEOUT: Duration = Duration::from_secs(30);

/// Which provider searches and which reads pages. `auto` is Firecrawl Local; `connection:<id>`
/// reads through a linked Cloudflare account; anything else is a provider id.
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
    /// Where `firecrawl-local` was found; none means it is not installed.
    pub local_path: Option<String>,
    pub local_running: bool,
}

struct Running {
    child: Child,
    base: String,
    token: String,
}

/// The Firecrawl Local server this app started, if any.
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

/// `firecrawl-local` on PATH or in Cargo's bin folder, where `cargo install` puts it.
pub fn local_binary() -> Option<PathBuf> {
    let name = if cfg!(windows) {
        "firecrawl-local.exe"
    } else {
        "firecrawl-local"
    };
    let cargo_bin = std::env::var_os("CARGO_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
                .map(|h| PathBuf::from(h).join(".cargo"))
        })
        .map(|c| c.join("bin"));
    std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect::<Vec<_>>())
        .unwrap_or_default()
        .into_iter()
        .chain(cargo_bin)
        .map(|dir| dir.join(name))
        .find(|p| p.is_file())
}

impl LocalServer {
    /// The running server's address and token, starting it on first use.
    async fn ensure(&self) -> Result<(String, String), String> {
        let mut slot = self.0.lock().await;
        if let Some(r) = slot.as_mut() {
            if r.child.try_wait().ok().flatten().is_none() {
                return Ok((r.base.clone(), r.token.clone()));
            }
            *slot = None;
        }
        let exe = local_binary().ok_or("Firecrawl Local is not installed. Install it with `cargo install firecrawl-local`, or pick another web provider in Settings.")?;
        let port = crate::llm::engine::free_port().map_err(|e| e.to_string())?;
        let token = crate::llm::engine::new_api_key();
        let mut cmd = Command::new(exe);
        cmd.args([
            "serve",
            "--host",
            "127.0.0.1",
            "--port",
            &port.to_string(),
            "--token",
            &token,
        ])
        // Decision (privacy): only search goes to Firecrawl's cloud; pages that block a local
        // read fail instead of being fetched by Firecrawl's servers.
        .env("FIRECRAWL_CLOUD", "search")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        let child = cmd
            .spawn()
            .map_err(|e| format!("Firecrawl Local did not start: {e}"))?;
        crate::job_object::bind(&child);
        let base = format!("http://127.0.0.1:{port}");
        let client = reqwest::Client::new();
        for _ in 0..50 {
            let ok = client
                .get(format!("{base}/health"))
                .send()
                .await
                .is_ok_and(|r| r.status().is_success());
            if ok {
                *slot = Some(Running {
                    child,
                    base: base.clone(),
                    token: token.clone(),
                });
                return Ok((base, token));
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
        Err("Firecrawl Local started but did not answer in 10 seconds.".into())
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

/// Searches with the chosen provider; the text is what the model sees.
pub async fn search(app: &AppHandle, query: &str, limit: u32) -> Result<String, String> {
    let choice = settings(app).search;
    let (p, key, base) = resolve(app, &choice).await?;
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
        local_path: local_binary().map(|p| p.to_string_lossy().into_owned()),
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
pub fn web_set_key(id: String, key: Option<String>) -> Result<(), String> {
    shared::provider(&id).ok_or("Unknown web provider.")?;
    let entry = key_entry(&id)?;
    match key.map(|k| k.trim().to_owned()).filter(|k| !k.is_empty()) {
        Some(k) => entry.set_password(&k).map_err(|e| e.to_string()),
        None => {
            let _ = entry.delete_credential();
            Ok(())
        }
    }
}
