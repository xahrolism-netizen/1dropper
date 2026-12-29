use crate::models::{AppRule, AppSettings, AppStoreData, AssetItem, Collection};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub fn default_data_dir() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("1dropper")
}

pub fn default_vault_dir() -> PathBuf {
    default_data_dir().join("vault")
}

pub fn default_downloads_dir() -> PathBuf {
    default_data_dir().join("downloads")
}

pub fn store_file_path() -> PathBuf {
    default_data_dir().join("store.json")
}

pub fn default_workspace_folder_id() -> String {
    option_env!("ONEDROPPER_DEFAULT_WORKSPACE_ID")
        .unwrap_or("")
        .trim()
        .to_string()
}

pub fn default_store() -> AppStoreData {
    let vault_dir = default_vault_dir().to_string_lossy().to_string();
    let downloads_dir = default_downloads_dir().to_string_lossy().to_string();
    AppStoreData {
        settings: AppSettings {
            edge_dock_enabled: true,
            edge_side: "right".to_string(),
            edge_y_percent: 0.45,
            hover_delay_ms: 140,
            hotkey_enabled: true,
            hotkey: "Alt+Space".to_string(),
            hotkey_summon_mode: "cursor".to_string(),
            auto_close_after_drag: true,
            auto_switch_by_app: true,
            storage_mode: "vault".to_string(),
            vault_dir,
            preview_bg: "dark".to_string(),
            online_mode: false,
            downloads_dir,
            drive_workspace_folder_id: default_workspace_folder_id(),
        },
        collections: vec![
            Collection {
                id: "col-footer".to_string(),
                name: "Footer & Brand".to_string(),
                color: "#EF233C".to_string(),
                icon: "sparkles".to_string(),
            },
            Collection {
                id: "col-video".to_string(),
                name: "Video & Motion".to_string(),
                color: "#F97316".to_string(),
                icon: "film".to_string(),
            },
            Collection {
                id: "col-design".to_string(),
                name: "PNG & Design".to_string(),
                color: "#EC4899".to_string(),
                icon: "image".to_string(),
            },
            Collection {
                id: "col-sfx".to_string(),
                name: "SFX & Audio".to_string(),
                color: "#06B6D4".to_string(),
                icon: "music".to_string(),
            },
        ],
        assets: vec![],
        app_rules: vec![],
    }
}

pub fn load_store() -> AppStoreData {
    let path = store_file_path();
    let _ = fs::create_dir_all(default_data_dir());
    let _ = fs::create_dir_all(default_vault_dir());
    let _ = fs::create_dir_all(default_downloads_dir());

    if let Ok(content) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppStoreData>(&content) {
            if parsed.collections.is_empty() {
                parsed.collections = default_store().collections;
            }
            if parsed.settings.vault_dir.trim().is_empty() {
                parsed.settings.vault_dir = default_vault_dir().to_string_lossy().to_string();
            }
            if parsed.settings.downloads_dir.trim().is_empty() {
                parsed.settings.downloads_dir =
                    default_downloads_dir().to_string_lossy().to_string();
            }
            if parsed.settings.drive_workspace_folder_id.trim().is_empty() {
                parsed.settings.drive_workspace_folder_id = default_workspace_folder_id();
            }
            return parsed;
        }
    }

    let data = default_store();
    let _ = save_store(&data);
    data
}

pub fn save_store(data: &AppStoreData) -> Result<(), String> {
    let dir = default_data_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed creating data dir: {e}"))?;
    let path = store_file_path();
    let tmp = dir.join("store.json.tmp");
    let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| format!("Failed writing store tmp: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Failed replacing store.json: {e}"))?;
    Ok(())
}

pub fn classify_ext(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "bmp" | "ico" | "avif" | "tif" | "tiff" => "image",
        "mp4" | "mov" | "webm" | "mkv" | "avi" | "m4v" | "wmv" => "video",
        "mp3" | "wav" | "ogg" | "flac" | "m4a" | "aac" | "aiff" => "audio",
        _ => "other",
    }
}

pub fn import_asset(
    store: &mut AppStoreData,
    source_path: &str,
    collection_id: &str,
) -> Result<AssetItem, String> {
    let src = Path::new(source_path);
    if !src.exists() || !src.is_file() {
        return Err(format!("File not found: {source_path}"));
    }

    let file_name = src
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "asset".to_string());
    let stem = src
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.clone());
    let ext = src
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let kind = classify_ext(&ext).to_string();
    let meta = fs::metadata(src).map_err(|e| e.to_string())?;
    let size_bytes = meta.len();

    let id = Uuid::new_v4().to_string();
    let target_col = if store.collections.iter().any(|c| c.id == collection_id) {
        collection_id.to_string()
    } else {
        store
            .collections
            .first()
            .map(|c| c.id.clone())
            .unwrap_or_else(|| "col-footer".to_string())
    };

    let final_path = if store.settings.storage_mode == "vault" {
        let vault = PathBuf::from(&store.settings.vault_dir);
        fs::create_dir_all(&vault).map_err(|e| format!("Failed creating vault dir: {e}"))?;
        let short_id = &id[..8];
        let safe_name = file_name
            .chars()
            .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') { '_' } else { c })
            .collect::<String>();
        let dest = vault.join(format!("{short_id}_{safe_name}"));
        fs::copy(src, &dest).map_err(|e| format!("Failed copying asset to vault: {e}"))?;
        dest.to_string_lossy().to_string()
    } else {
        src.canonicalize()
            .unwrap_or_else(|_| src.to_path_buf())
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_string()
    };

    let added_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let item = AssetItem {
        id,
        name: stem,
        file_path: final_path,
        original_path: source_path.to_string(),
        collection_id: target_col,
        kind,
        ext,
        size_bytes,
        pinned: false,
        added_at,
    };

    store.assets.insert(0, item.clone());
    save_store(store)?;
    Ok(item)
}

pub fn upsert_app_rule(store: &mut AppStoreData, rule: AppRule) -> Result<(), String> {
    let key = rule.process_name.to_lowercase();
    if let Some(existing) = store
        .app_rules
        .iter_mut()
        .find(|r| r.process_name.to_lowercase() == key)
    {
        *existing = rule;
    } else {
        store.app_rules.push(rule);
    }
    save_store(store)
}
