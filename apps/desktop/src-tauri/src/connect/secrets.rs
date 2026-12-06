use super::error::ConnectError;
use super::oauth::Credential;

/// Decision (security): credentials live in the OS key store (Windows Credential Manager, macOS
/// Keychain, Secret Service on Linux), never in settings files or the catalog.
const SERVICE: &str = "com.nexonauts.airlock";

fn entry(connection_id: &str) -> Result<keyring::Entry, ConnectError> {
    keyring::Entry::new(SERVICE, connection_id).map_err(|e| ConnectError::Secrets(e.to_string()))
}

pub fn put(connection_id: &str, credential: &Credential) -> Result<(), ConnectError> {
    let text =
        serde_json::to_string(credential).map_err(|e| ConnectError::Secrets(e.to_string()))?;
    entry(connection_id)?
        .set_password(&text)
        .map_err(|e| ConnectError::Secrets(e.to_string()))
}

pub fn get(connection_id: &str) -> Result<Credential, ConnectError> {
    entry(connection_id)?
        .get_password()
        .map(|text| Credential::parse(&text))
        .map_err(|e| ConnectError::Secrets(e.to_string()))
}

/// Removing a key that is already gone is not an error.
pub fn delete(connection_id: &str) -> Result<(), ConnectError> {
    match entry(connection_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(ConnectError::Secrets(e.to_string())),
    }
}
