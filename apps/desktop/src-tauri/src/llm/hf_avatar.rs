use super::hf::{client, valid_name};
use base64::Engine;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};
use tauri::AppHandle;

const AVATAR_HOST: &str = "https://cdn-avatars.huggingface.co/";
const MAX_BYTES: usize = 512 * 1024;
/// A publisher with no avatar is asked again after this long, in case they add one.
const RETRY_MISSING: Duration = Duration::from_secs(7 * 24 * 60 * 60);

/// A publisher's avatar as a data URL, cached in `<app data>/avatars`. Decision (privacy): with
/// `fetch` false (models shown without contacting Hugging Face) only the disk cache is read.
/// Data URLs keep the CSP closed to remote images. Failures are not cached; "no avatar" is.
#[tauri::command]
#[specta::specta]
pub async fn llm_hf_avatar(
    app: AppHandle,
    name: String,
    fetch: bool,
) -> Result<Option<String>, String> {
    if !valid_name(&name) {
        return Err("That is not a valid publisher name".into());
    }
    let dir = avatars_dir(&app)?;
    let hit = dir.join(format!("{name}.txt"));
    let miss = dir.join(format!("{name}.none"));
    if let Ok(url) = std::fs::read_to_string(&hit) {
        return Ok(Some(url));
    }
    if !fetch || recently(&miss) {
        return Ok(None);
    }
    match download(&name).await {
        Ok(Some(url)) => {
            let _ = std::fs::write(&hit, &url);
            Ok(Some(url))
        }
        Ok(None) => {
            let _ = std::fs::write(&miss, "");
            Ok(None)
        }
        Err(_) => Ok(None),
    }
}

fn avatars_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = crate::portable::app_data_dir(app)
        .map_err(|e| e.to_string())?
        .join("avatars");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn recently(path: &PathBuf) -> bool {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .is_some_and(|age| age < RETRY_MISSING)
}

/// Organizations and people have separate endpoints, and a name is only one of them.
async fn download(name: &str) -> Result<Option<String>, String> {
    let http = client()?;
    let mut avatar = None;
    for kind in ["organizations", "users"] {
        let res = http
            .get(format!("https://huggingface.co/api/{kind}/{name}/avatar"))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if res.status() == reqwest::StatusCode::NOT_FOUND {
            continue;
        }
        let body: serde_json::Value = res
            .error_for_status()
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        avatar = body["avatarUrl"].as_str().map(str::to_string);
        break;
    }
    let Some(url) = avatar.filter(|u| u.starts_with(AVATAR_HOST)) else {
        return Ok(None);
    };
    let res = http
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    let kind = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    Ok(data_url(&kind, &bytes))
}

/// Only small raster images become data URLs; anything else is treated as no avatar.
fn data_url(content_type: &str, bytes: &[u8]) -> Option<String> {
    let mime = content_type.split(';').next().unwrap_or_default().trim();
    let allowed = matches!(
        mime,
        "image/png" | "image/jpeg" | "image/webp" | "image/gif"
    );
    (allowed && !bytes.is_empty() && bytes.len() <= MAX_BYTES).then(|| {
        format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn data_url_takes_small_raster_images_only() {
        assert_eq!(
            data_url("image/png", b"x").as_deref(),
            Some("data:image/png;base64,eA==")
        );
        assert!(data_url("image/jpeg; charset=binary", b"x").is_some());
        assert!(data_url("image/svg+xml", b"<svg/>").is_none());
        assert!(data_url("text/html", b"x").is_none());
        assert!(data_url("image/png", &vec![0; MAX_BYTES + 1]).is_none());
        assert!(data_url("image/png", b"").is_none());
    }

    #[test]
    fn publisher_names_are_checked_before_use_in_paths_and_urls() {
        assert!(valid_name("LiquidAI"));
        assert!(!valid_name("../secrets"));
        assert!(!valid_name("a/b"));
        assert!(!valid_name(""));
    }
}
