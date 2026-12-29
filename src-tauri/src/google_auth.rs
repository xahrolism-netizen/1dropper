use crate::models::{GoogleAuthStatus, GoogleUserProfile};
use crate::store::default_data_dir;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::{form_urlencoded, Url};
use uuid::Uuid;

const GOOGLE_AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT: &str = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_SCOPES: &str = "openid email profile https://www.googleapis.com/auth/drive";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GoogleOAuthConfig {
    pub client_id: String,
    pub client_secret: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthStored {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: u64,
    pub user: GoogleUserProfile,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct UserInfoResponse {
    email: Option<String>,
    name: Option<String>,
    picture: Option<String>,
}

fn oauth_config_path() -> PathBuf {
    default_data_dir().join("google_oauth_config.json")
}

fn auth_tokens_path() -> PathBuf {
    default_data_dir().join("google_auth.json")
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn load_oauth_config() -> GoogleOAuthConfig {
    let path = oauth_config_path();
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(cfg) = serde_json::from_str::<GoogleOAuthConfig>(&raw) {
            if !cfg.client_id.trim().is_empty() {
                return cfg;
            }
        }
    }
    // Optional build-time embedded Desktop OAuth defaults for team distribution
    GoogleOAuthConfig {
        client_id: option_env!("ONEDROPPER_DEFAULT_CLIENT_ID")
            .unwrap_or("")
            .trim()
            .to_string(),
        client_secret: option_env!("ONEDROPPER_DEFAULT_CLIENT_SECRET")
            .unwrap_or("")
            .trim()
            .to_string(),
    }
}

pub fn save_oauth_config(client_id: String, client_secret: Option<String>) -> Result<GoogleOAuthConfig, String> {
    let mut current = load_oauth_config();
    current.client_id = client_id.trim().to_string();
    if let Some(sec) = client_secret {
        let trimmed = sec.trim().to_string();
        if !trimmed.is_empty() {
            current.client_secret = trimmed;
        }
    }
    let dir = default_data_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
    fs::write(oauth_config_path(), json).map_err(|e| e.to_string())?;
    Ok(current)
}

pub fn load_auth_stored() -> Option<GoogleAuthStored> {
    let raw = fs::read_to_string(auth_tokens_path()).ok()?;
    serde_json::from_str::<GoogleAuthStored>(&raw).ok()
}

fn save_auth_stored(stored: &GoogleAuthStored) -> Result<(), String> {
    let dir = default_data_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(stored).map_err(|e| e.to_string())?;
    fs::write(auth_tokens_path(), json).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn clear_auth_stored() -> Result<(), String> {
    let p = auth_tokens_path();
    if p.exists() {
        fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn get_auth_status() -> GoogleAuthStatus {
    let cfg = load_oauth_config();
    let stored = load_auth_stored();
    GoogleAuthStatus {
        signed_in: stored.is_some(),
        user: stored.map(|s| s.user),
        has_oauth_config: !cfg.client_id.trim().is_empty(),
        client_id: cfg.client_id,
        has_client_secret: !cfg.client_secret.trim().is_empty(),
    }
}

fn render_callback_html(ok: bool, title: &str, subtitle: &str) -> String {
    let badge_bg = if ok { "#ef233c" } else { "#7f1d1d" };
    let symbol = if ok { "&#10003;" } else { "!" };
    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>1dropper — Google Login</title>
<style>
  body {{
    margin: 0; height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #070709; color: #f5f5f7; font-family: "Segoe UI", system-ui, sans-serif;
  }}
  .card {{
    width: 380px; padding: 28px 26px; border-radius: 16px; text-align: center;
    background: #0e0e13; border: 1px solid #242430;
    box-shadow: 0 24px 60px rgba(0,0,0,0.8), 0 0 30px rgba(239,35,60,0.18);
  }}
  .badge {{
    width: 52px; height: 52px; margin: 0 auto 14px; border-radius: 14px;
    background: {badge_bg}; color: #fff; font-size: 26px; font-weight: 700;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 8px 24px rgba(239,35,60,0.38);
  }}
  h1 {{ margin: 0 0 8px; font-size: 18px; letter-spacing: -0.02em; }}
  p {{ margin: 0; font-size: 13px; color: #a1a1b0; line-height: 1.5; }}
  .brand {{ margin-top: 18px; font-size: 11px; color: #646473; }}
  .brand span {{ color: #ef233c; font-weight: 700; }}
</style>
</head>
<body>
  <div class="card">
    <div class="badge">{symbol}</div>
    <h1>{title}</h1>
    <p>{subtitle}</p>
    <div class="brand"><span>1</span>dropper · Stealth Asset Shelf</div>
  </div>
</body>
</html>"#
    )
}

async fn write_http_html(stream: &mut tokio::net::TcpStream, status: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
    let _ = stream.shutdown().await;
}

/// Starts Google OAuth 2.0 PKCE loopback login in the user's default system browser.
pub async fn login_with_google() -> Result<GoogleAuthStatus, String> {
    let cfg = load_oauth_config();
    if cfg.client_id.trim().is_empty() {
        return Err(
            "Google OAuth Client ID belum diisi. Masukkan Desktop OAuth Client ID di Settings → Google Drive."
                .to_string(),
        );
    }

    // Bind ephemeral localhost loopback port
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Gagal membuka loopback port lokal: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    // PKCE code_verifier & S256 challenge + CSRF state
    let code_verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let challenge_hash = Sha256::digest(code_verifier.as_bytes());
    let code_challenge = URL_SAFE_NO_PAD.encode(challenge_hash);
    let state = Uuid::new_v4().simple().to_string();

    let mut auth_url = Url::parse(GOOGLE_AUTH_ENDPOINT).map_err(|e| e.to_string())?;
    auth_url
        .query_pairs_mut()
        .append_pair("client_id", &cfg.client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", GOOGLE_SCOPES)
        .append_pair("code_challenge", &code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &state)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");

    open::that(auth_url.as_str()).map_err(|e| format!("Gagal membuka browser untuk login Google: {e}"))?;

    // Wait up to 3 minutes for Google redirect back to 127.0.0.1:<port>/callback
    let code = tokio::time::timeout(Duration::from_secs(180), async {
        loop {
            let (mut stream, _) = listener
                .accept()
                .await
                .map_err(|e| format!("Loopback accept error: {e}"))?;

            let mut buf = vec![0u8; 4096];
            let n = stream.read(&mut buf).await.unwrap_or(0);
            if n == 0 {
                continue;
            }
            let req = String::from_utf8_lossy(&buf[..n]);
            let first_line = req.lines().next().unwrap_or("");
            let path = first_line.split_whitespace().nth(1).unwrap_or("/");

            if !path.starts_with("/callback") {
                write_http_html(&mut stream, "404 Not Found", "Not Found").await;
                continue;
            }

            let parsed = Url::parse(&format!("http://127.0.0.1{path}"))
                .map_err(|e| format!("Invalid callback URL: {e}"))?;
            let params: HashMap<String, String> = parsed.query_pairs().into_owned().collect();

            if let Some(err) = params.get("error") {
                let html = render_callback_html(
                    false,
                    "Login Google Dibatalkan",
                    &format!("Google mengembalikan error: {err}. Kamu bisa tutup tab ini."),
                );
                write_http_html(&mut stream, "200 OK", &html).await;
                return Err(format!("Login dibatalkan oleh Google ({err})"));
            }

            if params.get("state").map(|s| s.as_str()) != Some(state.as_str()) {
                let html = render_callback_html(
                    false,
                    "State Tidak Cocok",
                    "Verifikasi keamanan OAuth gagal. Silakan coba login ulang dari 1dropper.",
                );
                write_http_html(&mut stream, "400 Bad Request", &html).await;
                return Err("OAuth state mismatch".to_string());
            }

            if let Some(code) = params.get("code") {
                let html = render_callback_html(
                    true,
                    "Login Google Berhasil!",
                    "Akun Gmail kamu sekarang terhubung ke 1dropper. Kamu boleh tutup tab browser ini dan kembali ke aplikasi.",
                );
                write_http_html(&mut stream, "200 OK", &html).await;
                return Ok(code.clone());
            }
        }
    })
    .await
    .map_err(|_| "Timeout menunggu login Google di browser (3 menit). Silakan coba lagi.".to_string())??;

    // Exchange authorization code for access_token & refresh_token
    let body = {
        let mut form_ser = form_urlencoded::Serializer::new(String::new());
        form_ser
            .append_pair("client_id", &cfg.client_id)
            .append_pair("code", &code)
            .append_pair("code_verifier", &code_verifier)
            .append_pair("grant_type", "authorization_code")
            .append_pair("redirect_uri", &redirect_uri);
        if !cfg.client_secret.trim().is_empty() {
            form_ser.append_pair("client_secret", &cfg.client_secret);
        }
        form_ser.finish()
    };

    let client = reqwest::Client::new();
    let token_resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Gagal menghubungi Google Token endpoint: {e}"))?;

    if !token_resp.status().is_success() {
        let txt = token_resp.text().await.unwrap_or_default();
        return Err(format!("Gagal tukar token Google: {txt}"));
    }

    let tokens: TokenResponse = token_resp
        .json()
        .await
        .map_err(|e| format!("Respon token Google tidak valid: {e}"))?;

    // Fetch user Gmail profile
    let profile_resp = client
        .get(GOOGLE_USERINFO_ENDPOINT)
        .bearer_auth(&tokens.access_token)
        .send()
        .await
        .map_err(|e| format!("Gagal mengambil profil Gmail: {e}"))?;

    let profile: UserInfoResponse = if profile_resp.status().is_success() {
        profile_resp.json().await.unwrap_or(UserInfoResponse {
            email: None,
            name: None,
            picture: None,
        })
    } else {
        UserInfoResponse {
            email: None,
            name: None,
            picture: None,
        }
    };

    let existing_refresh = load_auth_stored().and_then(|s| s.refresh_token);
    let stored = GoogleAuthStored {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token.or(existing_refresh),
        expires_at: now_unix() + tokens.expires_in.unwrap_or(3600),
        user: GoogleUserProfile {
            email: profile.email.unwrap_or_else(|| "Connected Gmail".to_string()),
            name: profile.name.unwrap_or_else(|| "Google Account".to_string()),
            picture: profile.picture.unwrap_or_default(),
        },
    };

    save_auth_stored(&stored)?;
    Ok(get_auth_status())
}

/// Returns a fresh access_token (auto-refreshing via refresh_token if expired).
/// Ready for Phase 2 Google Drive API calls!
#[allow(dead_code)]
pub async fn get_valid_access_token() -> Result<String, String> {
    let mut stored = load_auth_stored().ok_or_else(|| "Belum login Google.".to_string())?;
    if now_unix() + 60 < stored.expires_at {
        return Ok(stored.access_token);
    }

    let refresh_token = stored
        .refresh_token
        .clone()
        .ok_or_else(|| "Sesi Google habis. Silakan login ulang.".to_string())?;
    let cfg = load_oauth_config();
    if cfg.client_id.trim().is_empty() {
        return Err("Google OAuth Client ID tidak ditemukan.".to_string());
    }

    let refresh_body = {
        let mut form_ser = form_urlencoded::Serializer::new(String::new());
        form_ser
            .append_pair("client_id", &cfg.client_id)
            .append_pair("refresh_token", &refresh_token)
            .append_pair("grant_type", "refresh_token");
        if !cfg.client_secret.trim().is_empty() {
            form_ser.append_pair("client_secret", &cfg.client_secret);
        }
        form_ser.finish()
    };

    let client = reqwest::Client::new();
    let resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(refresh_body)
        .send()
        .await
        .map_err(|e| format!("Gagal refresh token Google: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Refresh token ditolak Google: {txt}"));
    }

    let refreshed: TokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Format refresh token tidak valid: {e}"))?;
    stored.access_token = refreshed.access_token.clone();
    stored.expires_at = now_unix() + refreshed.expires_in.unwrap_or(3600);
    save_auth_stored(&stored)?;
    Ok(stored.access_token)
}
