use super::error::ConnectError;
use super::retry::{with_retry, RetryPolicy};
use reqwest::{Method, RequestBuilder, Response};
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::fmt;
use std::sync::OnceLock;
use std::time::Duration;

/// Waiting this long for any answer counts as a failure. Streams set no total timeout.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Error bodies are cut to this before they reach a message, so a page of HTML never does.
const MAX_ERROR_CHARS: usize = 300;

/// A credential. It never prints, so it cannot leak through logs or error text.
#[derive(Clone)]
pub struct Secret(String);

impl Secret {
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secret([REDACTED])")
    }
}

#[derive(Debug, Clone)]
pub enum Auth {
    Bearer(Secret),
}

/// Where requests go and how they sign in. Every provider call is built from one of these, so
/// timeouts, auth, retries and error reading live in this file only.
#[derive(Debug, Clone)]
pub struct Endpoint {
    /// Names the service in error messages.
    pub provider: String,
    pub base_url: String,
    pub auth: Auth,
}

impl Endpoint {
    pub fn new(provider: impl Into<String>, base_url: impl Into<String>, auth: Auth) -> Self {
        Self {
            provider: provider.into(),
            base_url: base_url.into(),
            auth,
        }
    }

    /// The llama-server started by this app, which checks a per-launch key.
    pub fn local(port: u16, key: &str) -> Self {
        Self::new(
            "The local model",
            format!("http://127.0.0.1:{port}/v1"),
            Auth::Bearer(Secret::new(key)),
        )
    }

    pub fn url(&self, path: &str) -> String {
        if path.is_empty() {
            return self.base_url.clone();
        }
        format!(
            "{}/{}",
            self.base_url.trim_end_matches('/'),
            path.trim_start_matches('/')
        )
    }

    pub fn request(&self, method: Method, path: &str) -> RequestBuilder {
        let builder = client().request(method, self.url(path));
        match &self.auth {
            Auth::Bearer(secret) => builder.bearer_auth(secret.expose()),
        }
    }

    /// Sends once and turns any non-success answer into a typed error.
    pub async fn send(&self, request: RequestBuilder) -> Result<Response, ConnectError> {
        send(&self.provider, request).await
    }

    /// A JSON call with a timeout and retries. Only for calls that are safe to repeat.
    pub async fn json<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
        policy: RetryPolicy,
    ) -> Result<T, ConnectError> {
        let response = with_retry(policy, || {
            let mut request = self.request(method.clone(), path).timeout(REQUEST_TIMEOUT);
            if let Some(body) = body {
                request = request.json(body);
            }
            self.send(request)
        })
        .await?;
        response.json::<T>().await.map_err(|e| {
            ConnectError::Invalid(format!("{} sent an answer we could not read: {e}", self.provider))
        })
    }
}

/// A chat model to stream from: the local engine or a provider's OpenAI-compatible API.
#[derive(Debug, Clone)]
pub struct ChatTarget {
    pub endpoint: Endpoint,
    /// Sent as `model`; the local engine serves one model and needs none.
    pub model: Option<String>,
    /// Runs on this computer. Anything else gets the privacy gateway's cloud rules.
    pub local: bool,
    /// Reply length to ask for when the caller sets none.
    pub max_tokens: Option<u32>,
}

impl ChatTarget {
    pub fn local(port: u16, key: &str) -> Self {
        Self {
            endpoint: Endpoint::local(port, key),
            model: None,
            local: true,
            max_tokens: None,
        }
    }
}

/// Sends once for `provider` and turns any non-success answer into a typed error.
pub async fn send(provider: &str, request: RequestBuilder) -> Result<Response, ConnectError> {
    let response = request.send().await.map_err(|source| ConnectError::Network {
        provider: provider.to_owned(),
        source,
    })?;
    if response.status().is_success() {
        return Ok(response);
    }
    let status = response.status().as_u16();
    let retry_after = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok())
        .map(Duration::from_secs);
    let body = response.text().await.unwrap_or_default();
    Err(ConnectError::Http {
        provider: provider.to_owned(),
        status,
        message: error_message(&body),
        retry_after,
    })
}

/// The one HTTP client: shared connection pool, connect timeout.
pub(crate) fn client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .build()
            .unwrap_or_default()
    })
}

/// The readable part of an error body: Cloudflare's `errors`, OpenAI's `error`, or the text.
pub fn error_message(body: &str) -> String {
    let parsed = serde_json::from_str::<Value>(body).ok();
    let from_json = parsed.as_ref().and_then(|v| {
        v["errors"][0]["message"]
            .as_str()
            .or_else(|| v["error"]["message"].as_str())
            .or_else(|| v["error"].as_str())
            .map(str::to_owned)
    });
    let text = from_json.unwrap_or_else(|| body.trim().to_owned());
    if text.is_empty() {
        return "no details".into();
    }
    text.chars().take(MAX_ERROR_CHARS).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_never_print() {
        assert_eq!(format!("{:?}", Secret::new("sk-123")), "Secret([REDACTED])");
    }

    #[test]
    fn url_joins_without_double_slashes() {
        let e = Endpoint::new("t", "https://api.example.com/v1/", Auth::Bearer(Secret::new("k")));
        assert_eq!(e.url("/chat/completions"), "https://api.example.com/v1/chat/completions");
    }

    #[test]
    fn cloudflare_error_messages_are_extracted() {
        let body = r#"{"success":false,"errors":[{"code":10000,"message":"Authentication error"}]}"#;
        assert_eq!(error_message(body), "Authentication error");
    }

    #[test]
    fn openai_error_messages_are_extracted() {
        let body = r#"{"error":{"message":"model not found","type":"invalid_request_error"}}"#;
        assert_eq!(error_message(body), "model not found");
    }

    #[test]
    fn long_html_errors_are_cut() {
        let body = "<html>".repeat(200);
        assert_eq!(error_message(&body).chars().count(), MAX_ERROR_CHARS);
    }
}
