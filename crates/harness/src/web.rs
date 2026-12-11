//! Web providers from `packages/catalog/harness/web-providers.json`: builds each call and reads
//! each answer. No HTTP here, so it builds for wasm; the host sends the request it is given.

use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::OnceLock;

const SHARED: &str = include_str!("../../../packages/catalog/harness/web-providers.json");

#[derive(Debug, Clone, Deserialize)]
pub struct Endpoint {
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    pub body: Option<Value>,
    /// Search: where the result list is, and each field within a result.
    pub results: Option<String>,
    pub title: Option<String>,
    pub link: Option<String>,
    #[serde(default)]
    pub snippet: Vec<String>,
    pub published: Option<String>,
    /// Read: where the page text is (`@text` for the whole body).
    pub markdown: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct WebProvider {
    pub id: String,
    pub name: String,
    pub note: String,
    pub signup: String,
    /// Runs on this computer (Firecrawl Local); `{base}` is its address.
    #[serde(default)]
    pub local: bool,
    /// Works without a key.
    #[serde(default)]
    pub keyless: bool,
    pub search: Option<Endpoint>,
    pub read: Option<Endpoint>,
    /// Browser sign-in instead of a pasted key, for providers that offer OAuth with PKCE.
    #[serde(default)]
    pub oauth: Option<WebOAuth>,
}

/// An OAuth app for a web tool. The client id is not here: apps read it from `client_id_env`.
#[derive(Debug, Clone, Deserialize)]
pub struct WebOAuth {
    pub client_id_env: String,
    pub authorize_url: String,
    pub token_url: String,
    #[serde(default)]
    pub revoke_url: Option<String>,
    #[serde(default)]
    pub scopes: Vec<String>,
    /// The loopback port the desktop listens on for the reply.
    pub redirect_port: u16,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpRequest {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchResult {
    pub title: String,
    pub url: String,
    pub snippet: String,
    pub published: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page {
    pub url: String,
    pub title: Option<String>,
    pub markdown: String,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum WebError {
    #[error("{0} does not do that")]
    Unsupported(String),
    #[error("{0} needs an API key; add one in Settings")]
    NoKey(String),
    #[error("{0} answered with something unexpected: {1}")]
    BadAnswer(String, String),
}

#[derive(Deserialize)]
struct Shared {
    providers: Vec<WebProvider>,
}

pub fn providers() -> &'static [WebProvider] {
    static PROVIDERS: OnceLock<Vec<WebProvider>> = OnceLock::new();
    PROVIDERS.get_or_init(|| {
        serde_json::from_str::<Shared>(SHARED)
            .expect("web-providers.json is valid")
            .providers
    })
}

pub fn provider(id: &str) -> Option<&'static WebProvider> {
    providers().iter().find(|p| p.id == id)
}

/// What fills a template: the call's own values plus the key and local address.
pub struct Vars<'a> {
    pub key: Option<&'a str>,
    pub base: Option<&'a str>,
    pub query: &'a str,
    pub url: &'a str,
    pub limit: u32,
}

fn encode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

fn fill(template: &str, v: &Vars, in_url: bool) -> String {
    let enc = |s: &str| if in_url { encode(s) } else { s.to_owned() };
    template
        .replace("{base}", v.base.unwrap_or_default())
        .replace("{query}", &enc(v.query))
        .replace("{url_raw}", v.url)
        .replace("{url}", &enc(v.url))
        .replace("{limit}", &v.limit.to_string())
        .replace("{key}", &enc(v.key.unwrap_or_default()))
}

fn fill_body(body: &Value, v: &Vars) -> Value {
    match body {
        Value::String(s) if s == "{limit}" => Value::from(v.limit),
        Value::String(s) => Value::String(fill(s, v, false)),
        Value::Array(a) => Value::Array(a.iter().map(|x| fill_body(x, v)).collect()),
        Value::Object(o) => Value::Object(
            o.iter()
                .map(|(k, x)| (k.clone(), fill_body(x, v)))
                .collect(),
        ),
        other => other.clone(),
    }
}

fn request(p: &WebProvider, e: &Endpoint, v: &Vars) -> Result<HttpRequest, WebError> {
    let has_key = v.key.is_some_and(|k| !k.is_empty());
    if !has_key && !p.keyless {
        return Err(WebError::NoKey(p.name.clone()));
    }
    let headers = e
        .headers
        .iter()
        // A keyless call drops the headers that would carry an empty key.
        .filter(|(_, value)| has_key || !value.contains("{key}"))
        .map(|(k, value)| (k.clone(), fill(value, v, false)))
        .collect();
    let body = e.body.as_ref().map(|b| fill_body(b, v).to_string());
    let mut headers: Vec<(String, String)> = headers;
    if body.is_some() {
        headers.push(("content-type".into(), "application/json".into()));
    }
    Ok(HttpRequest {
        method: e.method.clone(),
        url: fill(&e.url, v, true),
        headers,
        body,
    })
}

pub fn search_request(
    p: &WebProvider,
    query: &str,
    limit: u32,
    key: Option<&str>,
    base: Option<&str>,
) -> Result<HttpRequest, WebError> {
    let e = p
        .search
        .as_ref()
        .ok_or_else(|| WebError::Unsupported(format!("{} search", p.name)))?;
    request(
        p,
        e,
        &Vars {
            key,
            base,
            query,
            url: "",
            limit,
        },
    )
}

pub fn read_request(
    p: &WebProvider,
    url: &str,
    key: Option<&str>,
    base: Option<&str>,
) -> Result<HttpRequest, WebError> {
    let e = p
        .read
        .as_ref()
        .ok_or_else(|| WebError::Unsupported(format!("{} page reading", p.name)))?;
    request(
        p,
        e,
        &Vars {
            key,
            base,
            query: "",
            url,
            limit: 0,
        },
    )
}

fn text_at(v: &Value, pointer: &str) -> Option<String> {
    v.pointer(pointer)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .filter(|s| !s.trim().is_empty())
}

/// Page titles often keep the HTML's line breaks and indentation.
fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Results from a search answer, at most `limit`.
pub fn parse_search(
    p: &WebProvider,
    body: &str,
    limit: usize,
) -> Result<Vec<SearchResult>, WebError> {
    let e = p
        .search
        .as_ref()
        .ok_or_else(|| WebError::Unsupported(format!("{} search", p.name)))?;
    let bad = |why: &str| WebError::BadAnswer(p.name.clone(), why.to_owned());
    let doc: Value = serde_json::from_str(body).map_err(|_| bad("not JSON"))?;
    let list = doc
        .pointer(e.results.as_deref().unwrap_or(""))
        .and_then(Value::as_array)
        .ok_or_else(|| bad("no result list"))?;
    Ok(list
        .iter()
        .filter_map(|r| {
            let url = text_at(r, e.link.as_deref()?)?;
            let title = e
                .title
                .as_deref()
                .and_then(|t| text_at(r, t))
                .map(|t| one_line(&t))
                .unwrap_or_else(|| url.clone());
            let snippet = e
                .snippet
                .iter()
                .find_map(|s| text_at(r, s))
                .unwrap_or_default();
            let published = e.published.as_deref().and_then(|t| text_at(r, t));
            Some(SearchResult {
                title,
                url,
                snippet: snippet.chars().take(400).collect(),
                published,
            })
        })
        .take(limit)
        .collect())
}

/// The page in a read answer.
pub fn parse_read(p: &WebProvider, url: &str, body: &str) -> Result<Page, WebError> {
    let e = p
        .read
        .as_ref()
        .ok_or_else(|| WebError::Unsupported(format!("{} page reading", p.name)))?;
    let bad = |why: &str| WebError::BadAnswer(p.name.clone(), why.to_owned());
    if e.markdown.as_deref() == Some("@text") {
        return if body.trim().is_empty() {
            Err(bad("an empty page"))
        } else {
            Ok(Page {
                url: url.to_owned(),
                title: None,
                markdown: body.to_owned(),
            })
        };
    }
    let doc: Value = serde_json::from_str(body).map_err(|_| bad("not JSON"))?;
    let markdown = e
        .markdown
        .as_deref()
        .and_then(|m| text_at(&doc, m))
        .ok_or_else(|| bad("no page text"))?;
    let title = e
        .title
        .as_deref()
        .and_then(|t| text_at(&doc, t))
        .map(|t| one_line(&t));
    Ok(Page {
        url: url.to_owned(),
        title,
        markdown,
    })
}

/// The text a model sees for search results, the same layout as apps/cloud's web_search.
pub fn format_results(provider: &str, results: &[SearchResult]) -> String {
    let mut out = format!("Results from {provider}:");
    for (i, r) in results.iter().enumerate() {
        let date = r
            .published
            .as_deref()
            .map(|d| format!(" ({d})"))
            .unwrap_or_default();
        out.push_str(&format!(
            "\n{}. {}\n   {}{}\n   {}",
            i + 1,
            r.title,
            r.url,
            date,
            r.snippet
        ));
    }
    out
}

/// The text a model sees for a page, the same layout as apps/cloud's read_page.
pub fn format_page(provider: &str, page: &Page) -> String {
    format!(
        "# {}\nSource: {} (read with {provider})\n\n{}",
        page.title.as_deref().unwrap_or(&page.url),
        page.url,
        page.markdown
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_provider_loads_and_can_do_something() {
        assert!(providers().len() >= 8);
        for p in providers() {
            assert!(p.search.is_some() || p.read.is_some(), "{}", p.id);
        }
        assert!(provider("firecrawl-local").unwrap().local);
    }

    #[test]
    fn builds_requests_like_cloud() {
        let brave = provider("brave").unwrap();
        let r = search_request(brave, "d1 & replicas", 5, Some("K"), None).unwrap();
        assert_eq!(
            r.url,
            "https://api.search.brave.com/res/v1/web/search?q=d1+%26+replicas&count=5"
        );
        assert!(r
            .headers
            .contains(&("x-subscription-token".into(), "K".into())));
        assert_eq!(
            search_request(brave, "q", 5, None, None),
            Err(WebError::NoKey("Brave Search".into()))
        );

        let tavily = search_request(provider("tavily").unwrap(), "q", 3, Some("K"), None).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&tavily.body.unwrap()).unwrap(),
            serde_json::json!({ "query": "q", "max_results": 3 })
        );

        // Firecrawl Local only reads; its keyless calls carry no auth header.
        assert!(provider("firecrawl-local").unwrap().search.is_none());
        let local = read_request(
            provider("firecrawl-local").unwrap(),
            "https://a.dev",
            None,
            Some("http://127.0.0.1:3002"),
        )
        .unwrap();
        assert_eq!(local.url, "http://127.0.0.1:3002/v2/scrape");
        assert!(
            !local.headers.iter().any(|(k, _)| k == "authorization"),
            "no token, no auth header"
        );

        let jina = read_request(
            provider("jina").unwrap(),
            "https://example.com/a?b=1",
            None,
            None,
        )
        .unwrap();
        assert_eq!(jina.url, "https://r.jina.ai/https://example.com/a?b=1");
    }

    #[test]
    fn reads_answers_like_cloud() {
        let brave = provider("brave").unwrap();
        let body = r#"{"web":{"results":[{"title":"D1","url":"https://a.dev","description":"read replicas","page_age":"2026-12-01"},{"url":"https://b.dev"}]}}"#;
        let found = parse_search(brave, body, 5).unwrap();
        assert_eq!(
            found[0],
            SearchResult {
                title: "D1".into(),
                url: "https://a.dev".into(),
                snippet: "read replicas".into(),
                published: Some("2026-12-01".into())
            }
        );
        assert_eq!(found[1].title, "https://b.dev");
        let exa = provider("exa").unwrap();
        let found = parse_search(
            exa,
            r#"{"results":[{"url":"https://e.dev","text":"full text"}]}"#,
            5,
        )
        .unwrap();
        assert_eq!(
            found[0].snippet, "full text",
            "falls back to the next snippet field"
        );
        let fc = provider("firecrawl-local").unwrap();
        let page = parse_read(
            fc,
            "https://a.dev",
            r#"{"success":true,"data":{"markdown":"Hi","metadata":{"title":"\n   A  page\n"}}}"#,
        )
        .unwrap();
        assert_eq!(
            (page.title.as_deref(), page.markdown.as_str()),
            (Some("A page"), "Hi")
        );
        assert!(parse_read(fc, "u", "{}").is_err());
        assert!(
            format_results("Brave Search", &parse_search(brave, body, 1).unwrap())
                .starts_with("Results from Brave Search:\n1. D1")
        );
    }
}
