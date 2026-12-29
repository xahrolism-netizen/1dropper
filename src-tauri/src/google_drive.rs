use crate::models::{DownloadProgressPayload, DriveAssetItem, DriveFolder};
use crate::store::classify_ext;
use serde::Deserialize;
use serde_json::json;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use url::Url;

const DRIVE_FILES_API: &str = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME: &str = "application/vnd.google-apps.folder";
const ROOT_FOLDER_NAME: &str = "1dropper";

#[derive(Debug, Deserialize)]
struct DriveListResponse {
    files: Option<Vec<RawDriveFile>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDriveOwner {
    display_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDriveFile {
    id: String,
    name: String,
    mime_type: Option<String>,
    size: Option<String>,
    thumbnail_link: Option<String>,
    web_view_link: Option<String>,
    shared: Option<bool>,
    owners: Option<Vec<RawDriveOwner>>,
}

pub fn sanitize_segment(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.').trim();
    if trimmed.is_empty() {
        "Uncategorized".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Computes `<downloads_dir>/<FolderName>/<FileName>` matching 1dropper's collection hierarchy.
pub fn resolve_download_path(downloads_dir: &str, folder_name: &str, file_name: &str) -> PathBuf {
    let safe_folder = sanitize_segment(folder_name);
    let safe_file = sanitize_segment(file_name);
    PathBuf::from(downloads_dir).join(safe_folder).join(safe_file)
}

fn to_drive_folder(raw: RawDriveFile, is_shared_scope: bool) -> DriveFolder {
    let owner_name = raw
        .owners
        .and_then(|mut o| if o.is_empty() { None } else { o.remove(0).display_name });
    DriveFolder {
        id: raw.id,
        name: raw.name,
        web_view_link: raw.web_view_link,
        shared: is_shared_scope || raw.shared.unwrap_or(false),
        owner_name,
    }
}

async fn create_folder_raw(
    client: &reqwest::Client,
    access_token: &str,
    name: &str,
    parent_id: Option<&str>,
) -> Result<DriveFolder, String> {
    let mut body = json!({
        "name": name.trim(),
        "mimeType": FOLDER_MIME,
    });
    if let Some(pid) = parent_id {
        body["parents"] = json!([pid]);
    }

    let mut url = Url::parse(DRIVE_FILES_API).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("fields", "id,name,webViewLink,shared,owners(displayName)")
        .append_pair("supportsAllDrives", "true");

    let resp = client
        .post(url.as_str())
        .bearer_auth(access_token)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Gagal membuat folder di Google Drive: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Google Drive error saat buat folder: {txt}"));
    }

    let raw: RawDriveFile = resp.json().await.map_err(|e| e.to_string())?;
    Ok(to_drive_folder(raw, false))
}

/// Finds or creates the root `1dropper` folder in My Drive (and seeds starter folders if brand new).
pub async fn ensure_root_folder(access_token: &str) -> Result<DriveFolder, String> {
    let client = reqwest::Client::new();
    let q = format!(
        "name = '{ROOT_FOLDER_NAME}' and mimeType = '{FOLDER_MIME}' and trashed = false and 'root' in parents"
    );

    let mut url = Url::parse(DRIVE_FILES_API).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("q", &q)
        .append_pair("fields", "files(id,name,webViewLink,shared,owners(displayName))")
        .append_pair("pageSize", "5");

    let resp = client
        .get(url.as_str())
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Gagal membaca root folder Google Drive: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Google Drive API error: {txt}"));
    }

    let list: DriveListResponse = resp.json().await.map_err(|e| e.to_string())?;
    if let Some(first) = list.files.and_then(|mut f| if f.is_empty() { None } else { Some(f.remove(0)) }) {
        return Ok(to_drive_folder(first, false));
    }

    // Create brand-new `1dropper` root folder and starter collections
    let root = create_folder_raw(&client, access_token, ROOT_FOLDER_NAME, None).await?;
    for starter in ["Footer & Brand", "Video & Motion", "PNG & Design", "SFX & Audio"] {
        let _ = create_folder_raw(&client, access_token, starter, Some(&root.id)).await;
    }
    Ok(root)
}

/// Extracts a clean Google Drive folder ID from either a full Drive URL or a raw ID.
pub fn extract_drive_folder_id(input: &str) -> String {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(parsed) = Url::parse(trimmed) {
        // Format: https://drive.google.com/drive/folders/<ID>?usp=sharing
        // or https://drive.google.com/drive/u/0/folders/<ID>
        if let Some(mut segs) = parsed.path_segments() {
            while let Some(seg) = segs.next() {
                if seg == "folders" {
                    if let Some(id) = segs.next() {
                        let clean = id.trim_matches('/');
                        if !clean.is_empty() {
                            return clean.to_string();
                        }
                    }
                }
            }
        }
        // Format: https://drive.google.com/open?id=<ID>
        for (k, v) in parsed.query_pairs() {
            if k == "id" && !v.trim().is_empty() {
                return v.trim().to_string();
            }
        }
    }
    // Fallback: treat input as raw folder ID
    trimmed
        .split(['?', '#', '/'])
        .next()
        .unwrap_or(trimmed)
        .trim()
        .to_string()
}

pub async fn get_folder_metadata(
    access_token: &str,
    folder_id: &str,
) -> Result<DriveFolder, String> {
    let client = reqwest::Client::new();
    let mut url = Url::parse(&format!("{DRIVE_FILES_API}/{folder_id}"))
        .map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("fields", "id,name,webViewLink,shared,owners(displayName)")
        .append_pair("supportsAllDrives", "true");

    let resp = client
        .get(url.as_str())
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Gagal mengakses Workspace Folder Drive: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        if status.as_u16() == 404 || status.as_u16() == 403 {
            return Err(
                "Folder Workspace tidak ditemukan atau akun Gmail kamu belum diberi akses Share ke folder tersebut."
                    .to_string(),
            );
        }
        return Err(format!("Google Drive error ({status}): {txt}"));
    }

    let raw: RawDriveFile = resp.json().await.map_err(|e| e.to_string())?;
    Ok(to_drive_folder(raw, false))
}

/// Lists folders in either `"mine"` (Default Team Workspace if configured, else personal `1dropper`)
/// or `"shared"` (Shared with me).
pub async fn list_drive_folders(
    access_token: &str,
    scope: &str,
    workspace_folder_id: &str,
) -> Result<(Option<DriveFolder>, Vec<DriveFolder>), String> {
    let client = reqwest::Client::new();

    if scope == "shared" {
        let q = format!("sharedWithMe = true and mimeType = '{FOLDER_MIME}' and trashed = false");
        let mut url = Url::parse(DRIVE_FILES_API).map_err(|e| e.to_string())?;
        url.query_pairs_mut()
            .append_pair("q", &q)
            .append_pair("fields", "files(id,name,webViewLink,shared,owners(displayName))")
            .append_pair("orderBy", "modifiedTime desc")
            .append_pair("pageSize", "100")
            .append_pair("supportsAllDrives", "true")
            .append_pair("includeItemsFromAllDrives", "true");

        let resp = client
            .get(url.as_str())
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Gagal memuat Shared Folders: {e}"))?;

        if !resp.status().is_success() {
            let txt = resp.text().await.unwrap_or_default();
            return Err(format!("Google Drive error (shared): {txt}"));
        }

        let list: DriveListResponse = resp.json().await.map_err(|e| e.to_string())?;
        let folders = list
            .files
            .unwrap_or_default()
            .into_iter()
            .map(|f| to_drive_folder(f, true))
            .collect();
        return Ok((None, folders));
    }

    // Default workspace: use configured shared Team Workspace Folder ID if set,
    // otherwise auto-create/use personal `My Drive / 1dropper`.
    let clean_ws = extract_drive_folder_id(workspace_folder_id);
    let root = if !clean_ws.is_empty() {
        get_folder_metadata(access_token, &clean_ws).await?
    } else {
        ensure_root_folder(access_token).await?
    };

    let q = format!(
        "'{}' in parents and mimeType = '{FOLDER_MIME}' and trashed = false",
        root.id
    );
    let mut url = Url::parse(DRIVE_FILES_API).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("q", &q)
        .append_pair("fields", "files(id,name,webViewLink,shared,owners(displayName))")
        .append_pair("orderBy", "name")
        .append_pair("pageSize", "100")
        .append_pair("supportsAllDrives", "true")
        .append_pair("includeItemsFromAllDrives", "true");

    let resp = client
        .get(url.as_str())
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Gagal memuat subfolder Workspace di Drive: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Google Drive error: {txt}"));
    }

    let list: DriveListResponse = resp.json().await.map_err(|e| e.to_string())?;
    let mut folders: Vec<DriveFolder> = list
        .files
        .unwrap_or_default()
        .into_iter()
        .map(|f| to_drive_folder(f, !clean_ws.is_empty()))
        .collect();

    // If a custom shared workspace folder has no subfolders yet, expose the workspace root itself
    // so files placed directly inside it are still immediately accessible!
    if folders.is_empty() && !clean_ws.is_empty() {
        folders.push(root.clone());
    }

    Ok((Some(root), folders))
}

/// Creates a folder directly inside the active Workspace root (or inside a chosen parent folder).
pub async fn create_drive_folder(
    access_token: &str,
    name: &str,
    parent_id: Option<&str>,
    workspace_folder_id: &str,
) -> Result<DriveFolder, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Nama folder tidak boleh kosong.".to_string());
    }
    let client = reqwest::Client::new();
    let target_parent = match parent_id {
        Some(pid) if !pid.trim().is_empty() => pid.to_string(),
        _ => {
            let clean_ws = extract_drive_folder_id(workspace_folder_id);
            if !clean_ws.is_empty() {
                clean_ws
            } else {
                ensure_root_folder(access_token).await?.id
            }
        }
    };
    create_folder_raw(&client, access_token, trimmed, Some(&target_parent)).await
}

/// Lists all files inside a specific Google Drive folder and checks local download cache status.
pub async fn list_drive_files(
    access_token: &str,
    folder_id: &str,
    folder_name: &str,
    downloads_dir: &str,
) -> Result<Vec<DriveAssetItem>, String> {
    let client = reqwest::Client::new();
    let q = format!(
        "'{folder_id}' in parents and mimeType != '{FOLDER_MIME}' and trashed = false"
    );
    let mut url = Url::parse(DRIVE_FILES_API).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("q", &q)
        .append_pair(
            "fields",
            "files(id,name,mimeType,size,thumbnailLink,webViewLink)",
        )
        .append_pair("orderBy", "modifiedTime desc")
        .append_pair("pageSize", "100")
        .append_pair("supportsAllDrives", "true")
        .append_pair("includeItemsFromAllDrives", "true");

    let resp = client
        .get(url.as_str())
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| format!("Gagal memuat file dari Google Drive: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Google Drive error saat baca file: {txt}"));
    }

    let list: DriveListResponse = resp.json().await.map_err(|e| e.to_string())?;
    let mut items = Vec::new();

    for f in list.files.unwrap_or_default() {
        let mime = f.mime_type.unwrap_or_default();
        // Skip Google Docs/Sheets/Slides virtual workspace documents (not binary drag-drop media)
        if mime.starts_with("application/vnd.google-apps.") {
            continue;
        }
        let path_obj = Path::new(&f.name);
        let ext = path_obj
            .extension()
            .map(|s| s.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let display_name = path_obj
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| f.name.clone());
        let kind = classify_ext(&ext).to_string();
        let size_bytes = f.size.and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);

        let local_candidate = resolve_download_path(downloads_dir, folder_name, &f.name);
        let is_downloaded = local_candidate.exists()
            && fs::metadata(&local_candidate)
                .map(|m| m.len() > 0 && (size_bytes == 0 || m.len() == size_bytes))
                .unwrap_or(false);

        items.push(DriveAssetItem {
            id: f.id,
            name: f.name,
            display_name,
            mime_type: mime,
            kind,
            ext,
            size_bytes,
            thumbnail_link: f.thumbnail_link,
            web_view_link: f.web_view_link,
            folder_id: folder_id.to_string(),
            folder_name: folder_name.to_string(),
            is_downloaded,
            local_path: if is_downloaded {
                Some(local_candidate.to_string_lossy().to_string())
            } else {
                None
            },
        });
    }

    Ok(items)
}

/// Streams a file from Google Drive into `<downloads_dir>/<folder_name>/<file_name>`
/// while emitting realtime `download-progress` events to the UI popup.
pub async fn download_drive_file_with_progress(
    app: &AppHandle,
    access_token: &str,
    file_id: &str,
    file_name: &str,
    folder_name: &str,
    expected_size: u64,
    downloads_dir: &str,
) -> Result<String, String> {
    let target_path = resolve_download_path(downloads_dir, folder_name, file_name);
    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Gagal membuat folder downloads: {e}"))?;
    }

    // Emit initial downloading state
    let _ = app.emit(
        "download-progress",
        DownloadProgressPayload {
            id: file_id.to_string(),
            file_name: file_name.to_string(),
            collection_name: folder_name.to_string(),
            downloaded_bytes: 0,
            total_bytes: expected_size,
            percent: 2.0,
            status: "downloading".to_string(),
            local_path: None,
            error: None,
        },
    );

    let url = format!("{DRIVE_FILES_API}/{file_id}?alt=media&supportsAllDrives=true");
    let client = reqwest::Client::new();
    let mut resp = client
        .get(&url)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| {
            let msg = format!("Koneksi download Drive gagal: {e}");
            let _ = app.emit(
                "download-progress",
                DownloadProgressPayload {
                    id: file_id.to_string(),
                    file_name: file_name.to_string(),
                    collection_name: folder_name.to_string(),
                    downloaded_bytes: 0,
                    total_bytes: expected_size,
                    percent: 0.0,
                    status: "error".to_string(),
                    local_path: None,
                    error: Some(msg.clone()),
                },
            );
            msg
        })?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        let msg = format!("Google Drive download gagal ({status_code}): {txt}");
        let _ = app.emit(
            "download-progress",
            DownloadProgressPayload {
                id: file_id.to_string(),
                file_name: file_name.to_string(),
                collection_name: folder_name.to_string(),
                downloaded_bytes: 0,
                total_bytes: expected_size,
                percent: 0.0,
                status: "error".to_string(),
                local_path: None,
                error: Some(msg.clone()),
            },
        );
        return Err(msg);
    }

    let total_bytes = resp.content_length().unwrap_or(expected_size);
    let part_path = target_path.with_extension(format!(
        "{}.part",
        target_path
            .extension()
            .map(|e| e.to_string_lossy().to_string())
            .unwrap_or_else(|| "tmp".to_string())
    ));

    let mut file = fs::File::create(&part_path)
        .map_err(|e| format!("Gagal membuat file tujuan download: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();

    while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Stream error: {e}"))? {
        file.write_all(&chunk)
            .map_err(|e| format!("Gagal menulis file download: {e}"))?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(55) {
            let pct = if total_bytes > 0 {
                ((downloaded as f64) / (total_bytes as f64) * 100.0).min(99.0)
            } else {
                50.0
            };
            let _ = app.emit(
                "download-progress",
                DownloadProgressPayload {
                    id: file_id.to_string(),
                    file_name: file_name.to_string(),
                    collection_name: folder_name.to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percent: pct,
                    status: "downloading".to_string(),
                    local_path: None,
                    error: None,
                },
            );
            last_emit = Instant::now();
        }
    }

    drop(file);
    if target_path.exists() {
        let _ = fs::remove_file(&target_path);
    }
    fs::rename(&part_path, &target_path)
        .map_err(|e| format!("Gagal menyelesaikan file download: {e}"))?;

    let final_str = target_path.to_string_lossy().to_string();
    let _ = app.emit(
        "download-progress",
        DownloadProgressPayload {
            id: file_id.to_string(),
            file_name: file_name.to_string(),
            collection_name: folder_name.to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.max(downloaded),
            percent: 100.0,
            status: "done".to_string(),
            local_path: Some(final_str.clone()),
            error: None,
        },
    );

    Ok(final_str)
}

/// Uploads a local file into the selected Google Drive folder via multipart/related upload.
pub async fn upload_file_to_drive(
    access_token: &str,
    folder_id: &str,
    local_path: &str,
) -> Result<String, String> {
    let p = Path::new(local_path);
    if !p.exists() || !p.is_file() {
        return Err(format!("File tidak ditemukan: {local_path}"));
    }

    let file_name = p
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "asset".to_string());
    let ext = p
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let content_type = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    };

    let file_bytes = fs::read(p).map_err(|e| format!("Gagal membaca file lokal: {e}"))?;
    let boundary = "1dropper_multipart_boundary_928374";
    let metadata_json = json!({
        "name": file_name,
        "parents": [folder_id],
    })
    .to_string();

    let mut body = Vec::with_capacity(file_bytes.len() + 512);
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata_json}\r\n--{boundary}\r\nContent-Type: {content_type}\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(&file_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let url = format!("{DRIVE_UPLOAD_API}?uploadType=multipart&supportsAllDrives=true&fields=id,name");
    let client = reqwest::Client::new();
    let resp = client
        .post(&url)
        .bearer_auth(access_token)
        .header(
            "Content-Type",
            format!("multipart/related; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Upload ke Google Drive gagal: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Google Drive menolak upload: {txt}"));
    }

    Ok(file_name)
}

/// Moves a file in Google Drive to Trash.
pub async fn trash_drive_file(access_token: &str, file_id: &str) -> Result<(), String> {
    let url = format!("{DRIVE_FILES_API}/{file_id}?supportsAllDrives=true");
    let client = reqwest::Client::new();
    let resp = client
        .patch(&url)
        .bearer_auth(access_token)
        .json(&json!({ "trashed": true }))
        .send()
        .await
        .map_err(|e| format!("Gagal menghapus file di Drive: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Google Drive error saat hapus file: {txt}"));
    }
    Ok(())
}
