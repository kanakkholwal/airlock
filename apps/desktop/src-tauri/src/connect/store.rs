use super::error::{ConnectError, ErrorKind};
use super::manifest::Capability;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::{Path, PathBuf};

/// Whether a capability works on this connection, as last checked.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Availability {
    Ready,
    /// Not checked yet, because checking would cost the person usage.
    Untested,
    /// The key lacks the permission.
    NotGranted,
    Failed { reason: String },
}

impl Availability {
    pub fn from_error(err: &ConnectError) -> Self {
        match err.kind() {
            ErrorKind::Auth | ErrorKind::Denied => Self::NotGranted,
            _ => Self::Failed {
                reason: err.to_string(),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct CapabilityState {
    pub capability: Capability,
    pub availability: Availability,
}

/// A linked account. The key itself is in the OS key store under `id`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct Connection {
    pub id: String,
    pub provider: String,
    pub label: String,
    #[serde(default)]
    pub account_id: Option<String>,
    pub created_ms: f64,
    #[serde(default)]
    pub capabilities: Vec<CapabilityState>,
}

impl Connection {
    pub fn availability(&self, capability: Capability) -> Option<&Availability> {
        self.capabilities
            .iter()
            .find(|c| c.capability == capability)
            .map(|c| &c.availability)
    }
}

#[derive(Default, Serialize, Deserialize)]
struct File {
    connections: Vec<Connection>,
}

pub fn path(app_data: &Path) -> PathBuf {
    app_data.join("connections.json")
}

/// A missing file is an empty list; a broken one is an error so it is never overwritten blindly.
pub fn read(path: &Path) -> Result<Vec<Connection>, ConnectError> {
    match std::fs::read_to_string(path) {
        Ok(text) => serde_json::from_str::<File>(&text)
            .map(|f| f.connections)
            .map_err(|e| ConnectError::Store(format!("{} is unreadable: {e}", path.display()))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(ConnectError::Store(e.to_string())),
    }
}

/// Writes beside the file and renames over it, so a crash never leaves half a file.
pub fn write(path: &Path, connections: &[Connection]) -> Result<(), ConnectError> {
    let text = serde_json::to_string_pretty(&File {
        connections: connections.to_vec(),
    })
    .map_err(|e| ConnectError::Store(e.to_string()))?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text).map_err(|e| ConnectError::Store(e.to_string()))?;
    std::fs::rename(&temp, path).map_err(|e| ConnectError::Store(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Connection {
        Connection {
            id: "cf-1".into(),
            provider: "cloudflare".into(),
            label: "Personal".into(),
            account_id: Some("abc".into()),
            created_ms: 1.0,
            capabilities: vec![CapabilityState {
                capability: Capability::Chat,
                availability: Availability::Ready,
            }],
        }
    }

    #[test]
    fn connections_survive_a_round_trip() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = path(dir.path());
        write(&file, &[sample()]).expect("write");
        assert_eq!(read(&file).expect("read"), vec![sample()]);
    }

    #[test]
    fn a_missing_file_is_an_empty_list() {
        let dir = tempfile::tempdir().expect("temp dir");
        assert!(read(&path(dir.path())).expect("read").is_empty());
    }

    #[test]
    fn a_broken_file_is_an_error() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = path(dir.path());
        std::fs::write(&file, "{not json").expect("write");
        assert!(read(&file).is_err());
    }

    #[test]
    fn a_denied_key_reads_as_not_granted() {
        let err = ConnectError::Http {
            provider: "t".into(),
            status: 403,
            message: String::new(),
            retry_after: None,
        };
        assert_eq!(Availability::from_error(&err), Availability::NotGranted);
    }
}
