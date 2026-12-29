use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetItem {
    pub id: String,
    pub name: String,
    pub file_path: String,
    pub original_path: String,
    pub collection_id: String,
    pub kind: String, // "image" | "video" | "audio" | "other"
    pub ext: String,
    pub size_bytes: u64,
    pub pinned: bool,
    pub added_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub color: String,
    pub icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppRule {
    pub process_name: String,
    pub display_name: String,
    pub collection_id: Option<String>,
    pub auto_switch: bool,
    pub hide_edge_pill: bool,
}

fn default_false() -> bool {
    false
}

fn default_empty_string() -> String {
    String::new()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub edge_dock_enabled: bool,
    pub edge_side: String,         // "right" | "left"
    pub edge_y_percent: f64,       // 0.1..=0.9
    pub hover_delay_ms: u64,       // 50..=500
    pub hotkey_enabled: bool,
    pub hotkey: String,            // e.g. "Alt+Space"
    pub hotkey_summon_mode: String, // "cursor" | "edge"
    pub auto_close_after_drag: bool,
    pub auto_switch_by_app: bool,
    pub storage_mode: String,      // "vault" | "link"
    pub vault_dir: String,
    pub preview_bg: String,        // "dark" | "light"
    #[serde(default = "default_false")]
    pub online_mode: bool,         // false = Local Assets, true = Google Drive
    #[serde(default = "default_empty_string")]
    pub downloads_dir: String,     // downloads/<CollectionName>/<file>
    #[serde(default = "default_empty_string")]
    pub drive_workspace_folder_id: String, // Shared default 1dropper workspace folder ID
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleUserProfile {
    pub email: String,
    pub name: String,
    pub picture: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthStatus {
    pub signed_in: bool,
    pub user: Option<GoogleUserProfile>,
    pub has_oauth_config: bool,
    pub client_id: String,
    pub has_client_secret: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
    pub id: String,
    pub file_name: String,
    pub collection_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub status: String, // "downloading" | "done" | "error"
    pub local_path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveFolder {
    pub id: String,
    pub name: String,
    pub web_view_link: Option<String>,
    pub shared: bool,
    pub owner_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveAssetItem {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub mime_type: String,
    pub kind: String,
    pub ext: String,
    pub size_bytes: u64,
    pub thumbnail_link: Option<String>,
    pub web_view_link: Option<String>,
    pub folder_id: String,
    pub folder_name: String,
    pub is_downloaded: bool,
    pub local_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveDragResult {
    pub status: String, // "dropped" | "cancelled" | "downloaded_ready"
    pub local_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStoreData {
    pub settings: AppSettings,
    pub collections: Vec<Collection>,
    pub assets: Vec<AssetItem>,
    pub app_rules: Vec<AppRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAppInfo {
    pub process_name: String,
    pub display_name: String,
    pub window_title: String,
    pub exe_path: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveAppPayload {
    pub process_name: String,
    pub display_name: String,
    pub window_title: String,
}
