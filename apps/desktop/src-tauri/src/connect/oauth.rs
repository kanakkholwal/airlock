use super::error::ConnectError;
use super::http::Secret;
use super::manifest::{OAuthDef, ProviderDef};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// How long the browser has to come back after the person is sent to sign in.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);
/// An access token this close to expiry is refreshed before use.
const REFRESH_EARLY_MS: i64 = 60_000;
const MAX_REQUEST_BYTES: usize = 16 * 1024;
const CALLBACK_PATH: &str = "/oauth/callback";

const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><title>Airlock</title>\
<body style=\"font-family:system-ui;padding:3rem\"><h1>Signed in</h1>\
<p>You can close this tab and return to Airlock.</p></body>";

/// What is kept in the key store for a connection. Decision (security): an OAuth sign-in keeps a
/// refresh token (scoped, revocable from the provider) instead of a long-lived key.
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Credential {
    ApiToken {
        token: String,
    },
    #[serde(rename = "oauth")]
    OAuth {
        access_token: String,
        refresh_token: Option<String>,
        expires_at_ms: Option<i64>,
    },
}

impl Credential {
    /// Keys saved before credentials were typed were stored as the bare token.
    pub fn parse(stored: &str) -> Self {
        serde_json::from_str(stored).unwrap_or_else(|_| Self::ApiToken {
            token: stored.to_owned(),
        })
    }

    pub fn needs_refresh(&self, now_ms: i64) -> bool {
        match self {
            Self::OAuth {
                expires_at_ms: Some(at),
                refresh_token: Some(_),
                ..
            } => now_ms + REFRESH_EARLY_MS >= *at,
            _ => false,
        }
    }

    pub fn bearer(&self) -> Secret {
        match self {
            Self::ApiToken { token } => Secret::new(token.as_str()),
            Self::OAuth { access_token, .. } => Secret::new(access_token.as_str()),
        }
    }
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
}

impl TokenResponse {
    fn into_credential(self, now_ms: i64, previous_refresh: Option<String>) -> Credential {
        Credential::OAuth {
            access_token: self.access_token,
            // Some servers rotate the refresh token and some keep it; keep the old one if none came.
            refresh_token: self.refresh_token.or(previous_refresh),
            expires_at_ms: self.expires_in.map(|s| now_ms + s * 1000),
        }
    }
}

/// The secret half of PKCE and the value it is checked against.
pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

fn random_url_safe(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::rngs::OsRng.fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

pub fn challenge_for(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn new_pkce() -> Pkce {
    let verifier = random_url_safe(48);
    Pkce {
        challenge: challenge_for(&verifier),
        verifier,
    }
}

pub fn redirect_uri(def: &OAuthDef) -> String {
    format!("http://127.0.0.1:{}{CALLBACK_PATH}", def.redirect_port)
}

pub fn authorize_url(def: &OAuthDef, pkce: &Pkce, state: &str) -> Result<String, ConnectError> {
    let mut url = reqwest::Url::parse(&def.authorize_url)
        .map_err(|e| ConnectError::Invalid(format!("Bad sign-in address: {e}")))?;
    let mut query = url.query_pairs_mut();
    query
        .append_pair("response_type", "code")
        .append_pair("client_id", &def.client_id)
        .append_pair("redirect_uri", &redirect_uri(def))
        .append_pair("state", state)
        .append_pair("code_challenge", &pkce.challenge)
        .append_pair("code_challenge_method", "S256");
    // No scope parameter at all when none are listed; an empty one can be refused.
    if !def.scopes.is_empty() {
        query.append_pair("scope", &def.scopes.join(" "));
    }
    drop(query);
    Ok(url.into())
}

/// What the browser brought back to the loopback address.
#[derive(Debug, PartialEq)]
enum Callback {
    /// Something else, such as a favicon request; keep waiting.
    Ignore,
    Code(String),
    Refused(String),
}

fn parse_callback(request_line: &str, expected_state: &str) -> Result<Callback, ConnectError> {
    let Some(target) = request_line.split_whitespace().nth(1) else {
        return Ok(Callback::Ignore);
    };
    let url = reqwest::Url::parse(&format!("http://127.0.0.1{target}"))
        .map_err(|_| ConnectError::Invalid("The sign-in reply was malformed".into()))?;
    if url.path() != CALLBACK_PATH {
        return Ok(Callback::Ignore);
    }
    let get = |key: &str| {
        url.query_pairs()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.into_owned())
    };
    if get("state").as_deref() != Some(expected_state) {
        return Err(ConnectError::Invalid(
            "The sign-in reply did not match this request; try again".into(),
        ));
    }
    if let Some(error) = get("error") {
        let detail = get("error_description").unwrap_or(error);
        return Ok(Callback::Refused(detail));
    }
    Ok(get("code").map_or(Callback::Ignore, Callback::Code))
}

/// Waits for the browser to land on the loopback address and returns the code. Only this
/// computer can reach 127.0.0.1, and the `state` check ties the reply to this sign-in.
async fn wait_for_code(listener: TcpListener, state: &str) -> Result<String, ConnectError> {
    loop {
        let (mut stream, _) = listener
            .accept()
            .await
            .map_err(|e| ConnectError::Invalid(format!("Sign-in listener failed: {e}")))?;
        let mut buf = vec![0u8; MAX_REQUEST_BYTES];
        let read = stream.read(&mut buf).await.unwrap_or(0);
        let text = String::from_utf8_lossy(&buf[..read]);
        let first = text.lines().next().unwrap_or_default();
        let outcome = parse_callback(first, state);
        let body = match &outcome {
            Ok(Callback::Ignore) => "",
            _ => DONE_PAGE,
        };
        let reply = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(reply.as_bytes()).await;
        match outcome? {
            Callback::Ignore => continue,
            Callback::Code(code) => return Ok(code),
            Callback::Refused(why) => {
                return Err(ConnectError::Invalid(format!(
                    "Sign-in was not completed: {why}"
                )))
            }
        }
    }
}

fn oauth_of(provider: &ProviderDef) -> Result<&OAuthDef, ConnectError> {
    provider
        .oauth
        .as_ref()
        .filter(|o| !o.client_id.is_empty())
        .ok_or_else(|| {
            ConnectError::Invalid(format!(
                "Sign-in with {} is not set up yet. Use an API token for now.",
                provider.name
            ))
        })
}

async fn token_request(
    name: &str,
    def: &OAuthDef,
    form: &[(&str, &str)],
) -> Result<TokenResponse, ConnectError> {
    // Token endpoints take a form and no bearer header.
    let request = super::http::client()
        .post(&def.token_url)
        .timeout(Duration::from_secs(30))
        .form(form);
    super::http::send(name, request)
        .await?
        .json::<TokenResponse>()
        .await
        .map_err(|e| ConnectError::Invalid(format!("The sign-in answer was unreadable: {e}")))
}

/// Opens the provider's sign-in page with `open` and returns the credential once the person
/// agrees. Fails after five minutes so an abandoned tab does not hold the port.
pub async fn sign_in(
    provider: &ProviderDef,
    now_ms: i64,
    open: impl FnOnce(&str) -> Result<(), String>,
) -> Result<Credential, ConnectError> {
    sign_in_with(&provider.name, oauth_of(provider)?, now_ms, open).await
}

/// The same browser sign-in for anything with an OAuth app, such as a web tool.
pub async fn sign_in_with(
    name: &str,
    def: &OAuthDef,
    now_ms: i64,
    open: impl FnOnce(&str) -> Result<(), String>,
) -> Result<Credential, ConnectError> {
    let listener = TcpListener::bind(("127.0.0.1", def.redirect_port))
        .await
        .map_err(|e| {
            ConnectError::Invalid(format!(
                "Port {} is busy, so sign-in cannot listen for the reply: {e}",
                def.redirect_port
            ))
        })?;
    let pkce = new_pkce();
    let state = random_url_safe(24);
    open(&authorize_url(def, &pkce, &state)?).map_err(ConnectError::Invalid)?;
    log::info!(
        "Sign-in with {name}: browser opened, waiting on port {}",
        def.redirect_port
    );
    let code = tokio::time::timeout(SIGN_IN_TIMEOUT, wait_for_code(listener, &state))
        .await
        .map_err(|_| ConnectError::Invalid("Sign-in timed out; try again".into()))??;
    log::info!("Sign-in with {name}: reply received, exchanging the code");
    let redirect = redirect_uri(def);
    let token = token_request(
        name,
        def,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", &redirect),
            ("client_id", &def.client_id),
            ("code_verifier", &pkce.verifier),
        ],
    )
    .await?;
    log::info!("Sign-in with {name}: token received");
    Ok(token.into_credential(now_ms, None))
}

/// A new access token from the refresh token. Callers save the result, since the refresh
/// token may have rotated.
pub async fn refresh(
    provider: &ProviderDef,
    credential: &Credential,
    now_ms: i64,
) -> Result<Credential, ConnectError> {
    refresh_with(&provider.name, oauth_of(provider)?, credential, now_ms).await
}

pub async fn refresh_with(
    name: &str,
    def: &OAuthDef,
    credential: &Credential,
    now_ms: i64,
) -> Result<Credential, ConnectError> {
    let Credential::OAuth {
        refresh_token: Some(refresh),
        ..
    } = credential
    else {
        return Ok(credential.clone());
    };
    let token = token_request(
        name,
        def,
        &[
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh),
            ("client_id", &def.client_id),
        ],
    )
    .await?;
    Ok(token.into_credential(now_ms, Some(refresh.clone())))
}

/// Best effort: tells the provider to forget the grant when a connection is removed.
pub async fn revoke(provider: &ProviderDef, credential: &Credential) {
    if let Ok(def) = oauth_of(provider) {
        revoke_with(&provider.name, def, credential).await;
    }
}

pub async fn revoke_with(name: &str, def: &OAuthDef, credential: &Credential) {
    let (
        Some(url),
        Credential::OAuth {
            access_token,
            refresh_token,
            ..
        },
    ) = (&def.revoke_url, credential)
    else {
        return;
    };
    let token = refresh_token.as_deref().unwrap_or(access_token);
    let form = [("token", token), ("client_id", def.client_id.as_str())];
    let sent = super::http::client()
        .post(url)
        .timeout(Duration::from_secs(15))
        .form(&form)
        .send()
        .await;
    if let Err(e) = sent {
        log::warn!("Could not revoke the {name} sign-in: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const STATE: &str = "s1";

    #[test]
    fn pkce_challenge_matches_the_rfc_example() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            challenge_for(verifier),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn a_callback_with_the_right_state_yields_the_code() {
        let line = "GET /oauth/callback?code=abc&state=s1 HTTP/1.1";
        assert_eq!(
            parse_callback(line, STATE).ok(),
            Some(Callback::Code("abc".into()))
        );
    }

    #[test]
    fn a_callback_with_another_state_is_rejected() {
        let line = "GET /oauth/callback?code=abc&state=evil HTTP/1.1";
        assert!(parse_callback(line, STATE).is_err());
    }

    #[test]
    fn other_paths_are_ignored() {
        let line = "GET /favicon.ico HTTP/1.1";
        assert_eq!(parse_callback(line, STATE).ok(), Some(Callback::Ignore));
    }

    #[test]
    fn a_refusal_carries_the_reason() {
        let line = "GET /oauth/callback?error=access_denied&error_description=no&state=s1 HTTP/1.1";
        assert_eq!(
            parse_callback(line, STATE).ok(),
            Some(Callback::Refused("no".into()))
        );
    }

    #[test]
    fn bare_stored_tokens_read_as_api_tokens() {
        assert!(matches!(
            Credential::parse("cfut_abc"),
            Credential::ApiToken { .. }
        ));
    }

    #[test]
    fn tokens_close_to_expiry_need_a_refresh() {
        let c = Credential::OAuth {
            access_token: "a".into(),
            refresh_token: Some("r".into()),
            expires_at_ms: Some(100_000),
        };
        assert!(c.needs_refresh(50_000));
    }

    #[test]
    fn a_missing_refresh_token_keeps_the_previous_one() {
        let t = TokenResponse {
            access_token: "a".into(),
            refresh_token: None,
            expires_in: Some(3600),
        };
        let c = t.into_credential(0, Some("old".into()));
        assert!(matches!(c, Credential::OAuth { refresh_token: Some(r), .. } if r == "old"));
    }
}
