//! MCP servers the person connects to the desktop agent: a program on this computer (stdio) or
//! an HTTP server. Their tools join the chat loop under the same permission rules as built-in ones.
//!
//! Decision (security): only the person adds servers, through these commands; a model or agent
//! never can. A local server runs with the person's own rights, so its reads count as private.

use airlock_harness::mcp::{effect_for, mcp_tool_name, ServerKind};
use airlock_harness::permissions::{Effect, ToolHints};
use rmcp::model::CallToolRequestParams;
use rmcp::service::RunningService;
use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
use rmcp::transport::{ConfigureCommandExt, StreamableHttpClientTransport, TokioChildProcess};
use rmcp::{RoleClient, ServiceExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const CALL_TIMEOUT: Duration = Duration::from_secs(120);
const KEYRING_SERVICE: &str = "com.nexonauts.airlock";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Transport {
    /// A program this computer runs, speaking MCP over stdin and stdout.
    Stdio { command: String, args: Vec<String> },
    /// An MCP server over streamable HTTP. A token, if any, is kept in the OS key store.
    Http { url: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct McpServer {
    /// Short and readable: it becomes part of tool names (`mcp_<id>_<tool>`).
    pub id: String,
    pub name: String,
    pub transport: Transport,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct McpToolInfo {
    /// The name the model sees.
    pub name: String,
    pub tool: String,
    pub description: String,
    pub effect: String,
}

/// One MCP tool as the chat loop offers it.
#[derive(Debug, Clone)]
pub struct McpTool {
    pub server_id: String,
    pub server_name: String,
    pub kind: ServerKind,
    /// The server's own name for it.
    pub tool: String,
    /// `mcp_<server>_<tool>`, what the model sees and calls.
    pub exposed: String,
    pub description: String,
    pub schema: Value,
    pub effect: Effect,
}

impl McpTool {
    pub fn spec(&self) -> Value {
        serde_json::json!({
            "type": "function",
            "function": { "name": self.exposed, "description": self.description, "parameters": self.schema }
        })
    }
}

type Client = RunningService<RoleClient, ()>;

/// Open connections, by server id. A server connects on first use and stays connected.
#[derive(Default)]
pub struct McpHub {
    clients: Mutex<HashMap<String, Client>>,
}

pub fn manage(app: &AppHandle) {
    app.manage(McpHub::default());
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    crate::portable::app_data_dir(app)
        .map(|dir| dir.join("mcp.json"))
        .map_err(|e| e.to_string())
}

pub fn load(app: &AppHandle) -> Vec<McpServer> {
    config_path(app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save(app: &AppHandle, servers: &[McpServer]) -> Result<(), String> {
    let path = config_path(app)?;
    let text = serde_json::to_string_pretty(servers).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

fn token_entry(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("mcp:{id}")).map_err(|e| e.to_string())
}

fn token(id: &str) -> Option<String> {
    token_entry(id).ok()?.get_password().ok()
}

/// Lowercase letters, digits and underscores, at most 24, so tool names stay short and stable.
pub fn server_id(name: &str) -> String {
    let id: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect::<String>()
        .split('_')
        .filter(|p| !p.is_empty())
        .collect::<Vec<_>>()
        .join("_");
    id.chars().take(24).collect()
}

/// Plain HTTP only to this computer; anything else must be HTTPS.
pub fn check_transport(transport: &Transport) -> Result<(), String> {
    match transport {
        Transport::Stdio { command, .. } if command.trim().is_empty() => {
            Err("Give the command that starts the server.".into())
        }
        Transport::Stdio { .. } => Ok(()),
        Transport::Http { url } => {
            let parsed =
                url::Url::parse(url).map_err(|_| "That is not a valid URL.".to_string())?;
            let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
            match parsed.scheme() {
                "https" => Ok(()),
                "http" if local => Ok(()),
                _ => Err("Use an https:// address (http:// works only for this computer).".into()),
            }
        }
    }
}

fn kind(transport: &Transport) -> ServerKind {
    match transport {
        Transport::Stdio { .. } => ServerKind::Local,
        Transport::Http { .. } => ServerKind::Remote,
    }
}

async fn connect(server: &McpServer) -> Result<Client, String> {
    let connecting = async {
        match &server.transport {
            Transport::Stdio { command, args } => {
                // which_command finds npx.cmd and similar shims on Windows.
                let cmd = rmcp::transport::which_command(command)
                    .map_err(|e| format!("Could not find {command}: {e}"))?
                    .configure(|c| {
                        c.args(args);
                    });
                let transport = TokioChildProcess::new(cmd).map_err(|e| e.to_string())?;
                ().serve(transport).await.map_err(|e| e.to_string())
            }
            Transport::Http { url } => {
                let mut config = StreamableHttpClientTransportConfig::with_uri(url.as_str());
                config.auth_header = token(&server.id);
                let transport = StreamableHttpClientTransport::from_config(config);
                ().serve(transport).await.map_err(|e| e.to_string())
            }
        }
    };
    tokio::time::timeout(CONNECT_TIMEOUT, connecting)
        .await
        .map_err(|_| format!("{} did not answer in time.", server.name))?
}

fn hints(tool: &rmcp::model::Tool) -> ToolHints {
    tool.annotations
        .as_ref()
        .map(|a| ToolHints {
            read_only_hint: a.read_only_hint,
            destructive_hint: a.destructive_hint,
            open_world_hint: a.open_world_hint,
        })
        .unwrap_or_default()
}

fn effect_name(effect: Effect) -> String {
    serde_json::to_value(effect)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default()
}

impl McpHub {
    async fn tools_of(&self, server: &McpServer) -> Result<Vec<McpTool>, String> {
        let mut clients = self.clients.lock().await;
        if !clients.contains_key(&server.id) {
            clients.insert(server.id.clone(), connect(server).await?);
        }
        let client = &clients[&server.id];
        let listed = client.list_all_tools().await.map_err(|e| e.to_string());
        let listed = match listed {
            Ok(t) => t,
            Err(e) => {
                // A dead connection is dropped, so the next turn reconnects.
                clients.remove(&server.id);
                return Err(e);
            }
        };
        let kind = kind(&server.transport);
        Ok(listed
            .iter()
            .map(|t| McpTool {
                server_id: server.id.clone(),
                server_name: server.name.clone(),
                kind,
                tool: t.name.to_string(),
                exposed: mcp_tool_name(&server.id, &t.name),
                description: t
                    .description
                    .as_deref()
                    .unwrap_or(&t.name)
                    .chars()
                    .take(1000)
                    .collect(),
                schema: Value::Object((*t.input_schema).clone()),
                effect: effect_for(&hints(t), kind),
            })
            .collect())
    }

    /// Every enabled server's tools. A server that fails is left out of this turn, not fatal.
    pub async fn tools(&self, app: &AppHandle) -> Vec<McpTool> {
        let mut out = Vec::new();
        for server in load(app).into_iter().filter(|s| s.enabled) {
            match self.tools_of(&server).await {
                Ok(tools) => out.extend(tools),
                Err(e) => log::warn!("MCP server {} is unavailable: {e}", server.name),
            }
        }
        out
    }

    /// Runs a tool; text parts are joined, anything else is passed on as JSON.
    pub async fn call(&self, tool: &McpTool, args: Value) -> Result<String, String> {
        let clients = self.clients.lock().await;
        let client = clients
            .get(&tool.server_id)
            .ok_or_else(|| format!("{} is not connected.", tool.server_name))?;
        let mut params = CallToolRequestParams::new(tool.tool.clone());
        if let Value::Object(map) = args {
            params = params.with_arguments(map);
        }
        let result = tokio::time::timeout(CALL_TIMEOUT, client.call_tool(params))
            .await
            .map_err(|_| format!("{} took too long to answer.", tool.server_name))?
            .map_err(|e| e.to_string())?;
        let text = result
            .content
            .iter()
            .map(|c| match c.as_text() {
                Some(t) => t.text.clone(),
                None => serde_json::to_string(c).unwrap_or_default(),
            })
            .collect::<Vec<_>>()
            .join("\n");
        if result.is_error == Some(true) {
            Err(if text.is_empty() {
                "The MCP tool reported an error.".into()
            } else {
                text
            })
        } else {
            Ok(text)
        }
    }

    async fn disconnect(&self, id: &str) {
        if let Some(client) = self.clients.lock().await.remove(id) {
            let _ = client.cancel().await;
        }
    }
}

#[tauri::command]
#[specta::specta]
pub fn mcp_servers(app: AppHandle) -> Vec<McpServer> {
    load(&app)
}

/// Adds or replaces a server. `token`, for HTTP servers, goes to the OS key store only.
#[tauri::command]
#[specta::specta]
pub async fn mcp_add_server(
    app: AppHandle,
    hub: State<'_, McpHub>,
    name: String,
    transport: Transport,
    token: Option<String>,
) -> Result<McpServer, String> {
    check_transport(&transport)?;
    let id = server_id(&name);
    if id.is_empty() {
        return Err("Give the server a name with letters or digits.".into());
    }
    let server = McpServer {
        id: id.clone(),
        name: name.trim().into(),
        transport,
        enabled: true,
    };
    match token.filter(|t| !t.trim().is_empty()) {
        Some(t) => token_entry(&id)?
            .set_password(t.trim())
            .map_err(|e| e.to_string())?,
        None => {
            let _ = token_entry(&id).map(|e| e.delete_credential());
        }
    }
    hub.disconnect(&id).await;
    let mut servers = load(&app);
    servers.retain(|s| s.id != id);
    servers.push(server.clone());
    save(&app, &servers)?;
    Ok(server)
}

#[tauri::command]
#[specta::specta]
pub async fn mcp_remove_server(
    app: AppHandle,
    hub: State<'_, McpHub>,
    id: String,
) -> Result<(), String> {
    hub.disconnect(&id).await;
    let _ = token_entry(&id).map(|e| e.delete_credential());
    let mut servers = load(&app);
    servers.retain(|s| s.id != id);
    save(&app, &servers)
}

#[tauri::command]
#[specta::specta]
pub async fn mcp_set_enabled(
    app: AppHandle,
    hub: State<'_, McpHub>,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    if !enabled {
        hub.disconnect(&id).await;
    }
    let mut servers = load(&app);
    let server = servers
        .iter_mut()
        .find(|s| s.id == id)
        .ok_or("No such server.")?;
    server.enabled = enabled;
    save(&app, &servers)
}

/// Connects (if needed) and lists a server's tools, for the settings screen's "test" button.
#[tauri::command]
#[specta::specta]
pub async fn mcp_server_tools(
    app: AppHandle,
    hub: State<'_, McpHub>,
    id: String,
) -> Result<Vec<McpToolInfo>, String> {
    let server = load(&app)
        .into_iter()
        .find(|s| s.id == id)
        .ok_or("No such server.")?;
    Ok(hub
        .tools_of(&server)
        .await?
        .into_iter()
        .map(|t| McpToolInfo {
            name: t.exposed,
            tool: t.tool,
            description: t.description,
            effect: effect_name(t.effect),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_short_readable_and_safe() {
        assert_eq!(server_id("My GitHub!"), "my_github");
        assert_eq!(server_id("  "), "");
        assert_eq!(server_id(&"a".repeat(40)).len(), 24);
    }

    #[test]
    fn http_needs_https_unless_it_is_this_computer() {
        let http = |url: &str| Transport::Http { url: url.into() };
        assert!(check_transport(&http("https://mcp.example.com/mcp")).is_ok());
        assert!(check_transport(&http("http://localhost:3000/mcp")).is_ok());
        assert!(check_transport(&http("http://mcp.example.com/mcp")).is_err());
        assert!(check_transport(&Transport::Stdio {
            command: " ".into(),
            args: vec![]
        })
        .is_err());
    }

    #[test]
    fn a_local_servers_reads_are_private() {
        let read = ToolHints {
            read_only_hint: Some(true),
            ..Default::default()
        };
        assert_eq!(
            effect_for(
                &read,
                kind(&Transport::Stdio {
                    command: "x".into(),
                    args: vec![]
                })
            ),
            Effect::Private
        );
        assert_eq!(
            effect_for(
                &read,
                kind(&Transport::Http {
                    url: "https://x".into()
                })
            ),
            Effect::Read
        );
    }
}
