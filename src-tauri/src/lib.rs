mod google_auth;
mod google_drive;
mod models;
mod store;
mod win32_apps;
mod win32_drag;

use models::{
    ActiveAppPayload, AppRule, AppSettings, AppStoreData, AssetItem, Collection, DriveAssetItem,
    DriveDragResult, DriveFolder, GoogleAuthStatus, OpenAppInfo,
};
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use uuid::Uuid;

const PILL_W: f64 = 18.0;
const PILL_H: f64 = 148.0;
const DRAWER_W: f64 = 348.0;
const DRAWER_H: f64 = 568.0;

pub struct AppState {
    pub store: Mutex<AppStoreData>,
    pub last_active_app: Mutex<Option<ActiveAppPayload>>,
    pub is_expanded: AtomicBool,
    pub is_dragging: AtomicBool,
    pub is_pinned_open: AtomicBool,
    pub registered_hotkey: Mutex<Option<String>>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DrawerStatePayload {
    expanded: bool,
    mode: String, // "pill" | "edge" | "hotkey"
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AutoSwitchPayload {
    collection_id: String,
    process_name: String,
    display_name: String,
}

fn should_hide_edge_pill(state: &AppState) -> bool {
    let store = state.store.lock().unwrap();
    if !store.settings.edge_dock_enabled {
        return true;
    }
    if let Some(active) = state.last_active_app.lock().unwrap().as_ref() {
        let key = active.process_name.to_lowercase();
        if let Some(rule) = store
            .app_rules
            .iter()
            .find(|r| r.process_name.to_lowercase() == key)
        {
            if rule.hide_edge_pill {
                return true;
            }
        }
    }
    false
}

fn collapse_to_pill_internal(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.is_expanded.store(false, Ordering::SeqCst);
    state.is_pinned_open.store(false, Ordering::SeqCst);

    let (edge_side, edge_y_percent) = {
        let s = state.store.lock().unwrap();
        (s.settings.edge_side.clone(), s.settings.edge_y_percent)
    };
    let hide_pill = should_hide_edge_pill(&state);

    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit(
            "drawer-state",
            DrawerStatePayload {
                expanded: false,
                mode: "pill".to_string(),
            },
        );
        if hide_pill {
            let _ = win.hide();
        } else {
            #[cfg(windows)]
            if let Ok(hwnd) = win.hwnd() {
                let scale = win.scale_factor().unwrap_or(1.0);
                let pw = (PILL_W * scale).round() as i32;
                let ph = (PILL_H * scale).round() as i32;
                win32_apps::set_window_no_activate(hwnd.0 as isize, true);
                win32_apps::position_window_on_edge(hwnd.0 as isize, &edge_side, edge_y_percent, pw, ph);
            }
            let _ = win.show();
        }
    }
}

fn expand_drawer_internal(app: &AppHandle, mode: &str) {
    let state = app.state::<AppState>();
    state.is_expanded.store(true, Ordering::SeqCst);

    let (edge_side, edge_y_percent, summon_mode) = {
        let s = state.store.lock().unwrap();
        (
            s.settings.edge_side.clone(),
            s.settings.edge_y_percent,
            s.settings.hotkey_summon_mode.clone(),
        )
    };

    if let Some(win) = app.get_webview_window("main") {
        #[cfg(windows)]
        if let Ok(hwnd) = win.hwnd() {
            let scale = win.scale_factor().unwrap_or(1.0);
            let dw = (DRAWER_W * scale).round() as i32;
            let dh = (DRAWER_H * scale).round() as i32;

            if mode == "hotkey" {
                win32_apps::set_window_no_activate(hwnd.0 as isize, false);
                if summon_mode == "cursor" {
                    win32_apps::position_window_near_cursor(hwnd.0 as isize, dw, dh, true);
                } else {
                    win32_apps::position_window_on_edge(hwnd.0 as isize, &edge_side, edge_y_percent, dw, dh);
                }
                let _ = win.show();
                let _ = win.set_focus();
            } else {
                // Edge-hover expand: keep WS_EX_NOACTIVATE so we never steal focus from Premiere/Photoshop!
                win32_apps::set_window_no_activate(hwnd.0 as isize, true);
                win32_apps::position_window_on_edge(hwnd.0 as isize, &edge_side, edge_y_percent, dw, dh);
                let _ = win.show();
            }
        }

        let _ = win.emit(
            "drawer-state",
            DrawerStatePayload {
                expanded: true,
                mode: mode.to_string(),
            },
        );
    }
}

fn register_global_hotkey(app: &AppHandle, enabled: bool, shortcut_str: &str) -> Result<(), String> {
    let state = app.state::<AppState>();
    let gs = app.global_shortcut();

    // Unregister previous
    if let Some(prev) = state.registered_hotkey.lock().unwrap().take() {
        if let Ok(parsed) = prev.parse::<Shortcut>() {
            let _ = gs.unregister(parsed);
        }
    }

    if !enabled || shortcut_str.trim().is_empty() {
        return Ok(());
    }

    let parsed: Shortcut = shortcut_str
        .parse()
        .map_err(|e| format!("Invalid hotkey '{shortcut_str}': {e}"))?;

    let app_handle = app.clone();
    gs.on_shortcut(parsed, move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let st = app_handle.state::<AppState>();
            if st.is_dragging.load(Ordering::SeqCst) {
                return;
            }
            let expanded = st.is_expanded.load(Ordering::SeqCst);
            let h = app_handle.clone();
            let _ = app_handle.run_on_main_thread(move || {
                if expanded {
                    collapse_to_pill_internal(&h);
                } else {
                    expand_drawer_internal(&h, "hotkey");
                }
            });
        }
    })
    .map_err(|e| format!("Failed registering hotkey '{shortcut_str}': {e}"))?;

    *state.registered_hotkey.lock().unwrap() = Some(shortcut_str.to_string());
    Ok(())
}

fn broadcast_store(app: &AppHandle, data: &AppStoreData) {
    let _ = app.emit("store-updated", data.clone());
}

#[tauri::command]
fn get_store(state: State<AppState>) -> AppStoreData {
    state.store.lock().unwrap().clone()
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<AppState>,
    settings: AppSettings,
) -> Result<AppStoreData, String> {
    let hotkey_changed = {
        let cur = state.store.lock().unwrap();
        cur.settings.hotkey != settings.hotkey
            || cur.settings.hotkey_enabled != settings.hotkey_enabled
    };

    if hotkey_changed {
        register_global_hotkey(&app, settings.hotkey_enabled, &settings.hotkey)?;
    }

    let snapshot = {
        let mut s = state.store.lock().unwrap();
        s.settings = settings;
        store::save_store(&s)?;
        s.clone()
    };

    // Reposition edge pill live if currently collapsed
    if !state.is_expanded.load(Ordering::SeqCst) {
        let h = app.clone();
        let _ = app.run_on_main_thread(move || collapse_to_pill_internal(&h));
    }

    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn add_assets(
    app: AppHandle,
    state: State<AppState>,
    paths: Vec<String>,
    collection_id: String,
) -> Result<Vec<AssetItem>, String> {
    let mut added = Vec::new();
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        for p in paths {
            if let Ok(item) = store::import_asset(&mut s, &p, &collection_id) {
                added.push(item);
            }
        }
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(added)
}

#[tauri::command]
fn remove_asset(
    app: AppHandle,
    state: State<AppState>,
    asset_id: String,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        let vault_dir = s.settings.vault_dir.clone();
        if let Some(pos) = s.assets.iter().position(|a| a.id == asset_id) {
            let removed = s.assets.remove(pos);
            // Delete vaulted copy only if inside vault_dir and not referenced by another asset
            let still_used = s.assets.iter().any(|a| a.file_path == removed.file_path);
            if !still_used
                && !vault_dir.is_empty()
                && Path::new(&removed.file_path).starts_with(Path::new(&vault_dir))
            {
                let _ = std::fs::remove_file(&removed.file_path);
            }
        }
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn toggle_pin_asset(
    app: AppHandle,
    state: State<AppState>,
    asset_id: String,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        if let Some(a) = s.assets.iter_mut().find(|a| a.id == asset_id) {
            a.pinned = !a.pinned;
        }
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn rename_asset(
    app: AppHandle,
    state: State<AppState>,
    asset_id: String,
    name: String,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        if let Some(a) = s.assets.iter_mut().find(|a| a.id == asset_id) {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                a.name = trimmed.to_string();
            }
        }
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn move_asset_collection(
    app: AppHandle,
    state: State<AppState>,
    asset_id: String,
    collection_id: String,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        if s.collections.iter().any(|c| c.id == collection_id) {
            if let Some(a) = s.assets.iter_mut().find(|a| a.id == asset_id) {
                a.collection_id = collection_id;
            }
        }
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn create_collection(
    app: AppHandle,
    state: State<AppState>,
    name: String,
    color: String,
    icon: String,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        let col = Collection {
            id: format!("col-{}", &Uuid::new_v4().to_string()[..8]),
            name: name.trim().to_string(),
            color,
            icon,
        };
        s.collections.push(col);
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn update_collection(
    app: AppHandle,
    state: State<AppState>,
    id: String,
    name: String,
    color: String,
    icon: String,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        if let Some(c) = s.collections.iter_mut().find(|c| c.id == id) {
            c.name = name.trim().to_string();
            c.color = color;
            c.icon = icon;
        }
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn delete_collection(
    app: AppHandle,
    state: State<AppState>,
    id: String,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        if s.collections.len() <= 1 {
            return Err("Minimal harus ada 1 collection.".to_string());
        }
        s.collections.retain(|c| c.id != id);
        let fallback_id = s.collections[0].id.clone();
        for a in &mut s.assets {
            if a.collection_id == id {
                a.collection_id = fallback_id.clone();
            }
        }
        for r in &mut s.app_rules {
            if r.collection_id.as_deref() == Some(id.as_str()) {
                r.collection_id = None;
            }
        }
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn list_open_apps(state: State<AppState>) -> Vec<OpenAppInfo> {
    let active = state
        .last_active_app
        .lock()
        .unwrap()
        .as_ref()
        .map(|a| a.process_name.clone());
    #[cfg(windows)]
    {
        win32_apps::list_open_apps(active.as_deref())
    }
    #[cfg(not(windows))]
    {
        let _ = active;
        vec![]
    }
}

#[tauri::command]
fn get_active_app(state: State<AppState>) -> Option<ActiveAppPayload> {
    state.last_active_app.lock().unwrap().clone()
}

#[tauri::command]
fn upsert_app_rule(
    app: AppHandle,
    state: State<AppState>,
    rule: AppRule,
) -> Result<AppStoreData, String> {
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        store::upsert_app_rule(&mut s, rule)?;
        s.clone()
    };
    if !state.is_expanded.load(Ordering::SeqCst) {
        let h = app.clone();
        let _ = app.run_on_main_thread(move || collapse_to_pill_internal(&h));
    }
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn delete_app_rule(
    app: AppHandle,
    state: State<AppState>,
    process_name: String,
) -> Result<AppStoreData, String> {
    let key = process_name.to_lowercase();
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        s.app_rules.retain(|r| r.process_name.to_lowercase() != key);
        store::save_store(&s)?;
        s.clone()
    };
    if !state.is_expanded.load(Ordering::SeqCst) {
        let h = app.clone();
        let _ = app.run_on_main_thread(move || collapse_to_pill_internal(&h));
    }
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn expand_shelf(app: AppHandle, mode: String) {
    let h = app.clone();
    let _ = app.run_on_main_thread(move || expand_drawer_internal(&h, &mode));
}

#[tauri::command]
fn collapse_shelf(app: AppHandle, state: State<AppState>) {
    if state.is_dragging.load(Ordering::SeqCst) || state.is_pinned_open.load(Ordering::SeqCst) {
        return;
    }
    let h = app.clone();
    let _ = app.run_on_main_thread(move || collapse_to_pill_internal(&h));
}

#[tauri::command]
fn force_collapse_shelf(app: AppHandle) {
    let h = app.clone();
    let _ = app.run_on_main_thread(move || collapse_to_pill_internal(&h));
}

#[tauri::command]
fn set_pinned_open(state: State<AppState>, pinned: bool) {
    state.is_pinned_open.store(pinned, Ordering::SeqCst);
}

#[tauri::command]
fn set_shelf_focusable(app: AppHandle, focusable: bool) {
    let h = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = h.get_webview_window("main") {
            #[cfg(windows)]
            if let Ok(hwnd) = win.hwnd() {
                win32_apps::set_window_no_activate(hwnd.0 as isize, !focusable);
            }
            if focusable {
                let _ = win.set_focus();
            }
        }
    });
}

fn run_native_drag_internal(app: &AppHandle, file_paths: Vec<String>) -> Result<String, String> {
    let state = app.state::<AppState>();
    if state.is_dragging.swap(true, Ordering::SeqCst) {
        return Ok("busy".to_string());
    }

    let auto_close = state.store.lock().unwrap().settings.auto_close_after_drag;
    let is_pinned = state.is_pinned_open.load(Ordering::SeqCst);

    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    let h = app.clone();

    let run_res = app.run_on_main_thread(move || {
        // Hide drawer right as OS drag starts so the editor canvas/timeline underneath is 100% unobstructed!
        if let Some(win) = h.get_webview_window("main") {
            let _ = win.hide();
        }

        let drag_result = win32_drag::perform_native_file_drag(&file_paths);

        let st = h.state::<AppState>();
        st.is_dragging.store(false, Ordering::SeqCst);

        if auto_close && !is_pinned {
            collapse_to_pill_internal(&h);
        } else if let Some(win) = h.get_webview_window("main") {
            let _ = win.show();
        }

        let _ = tx.send(drag_result);
    });

    if let Err(e) = run_res {
        state.is_dragging.store(false, Ordering::SeqCst);
        return Err(format!("Failed scheduling native drag: {e}"));
    }

    rx.recv()
        .map_err(|e| format!("Drag channel error: {e}"))?
}

#[tauri::command]
fn start_file_drag(app: AppHandle, file_paths: Vec<String>) -> Result<String, String> {
    run_native_drag_internal(&app, file_paths)
}

#[tauri::command]
fn open_settings_window(app: AppHandle, tab: Option<String>) {
    let h = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = h.get_webview_window("settings") {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
            if let Some(t) = tab {
                let _ = win.emit("settings-navigate", t);
            }
        }
    });
}

#[tauri::command]
fn get_google_auth_status() -> GoogleAuthStatus {
    google_auth::get_auth_status()
}

#[tauri::command]
fn save_google_oauth_config(
    app: AppHandle,
    client_id: String,
    client_secret: Option<String>,
) -> Result<GoogleAuthStatus, String> {
    google_auth::save_oauth_config(client_id, client_secret)?;
    let status = google_auth::get_auth_status();
    let _ = app.emit("google-auth-changed", status.clone());
    Ok(status)
}

#[tauri::command]
async fn start_google_login(app: AppHandle) -> Result<GoogleAuthStatus, String> {
    let status = google_auth::login_with_google().await?;
    let _ = app.emit("google-auth-changed", status.clone());
    Ok(status)
}

#[tauri::command]
fn google_sign_out(app: AppHandle, state: State<AppState>) -> Result<GoogleAuthStatus, String> {
    google_auth::clear_auth_stored()?;
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        s.settings.online_mode = false;
        let _ = store::save_store(&s);
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    let status = google_auth::get_auth_status();
    let _ = app.emit("google-auth-changed", status.clone());
    Ok(status)
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DriveFoldersPayload {
    root: Option<DriveFolder>,
    folders: Vec<DriveFolder>,
}

#[tauri::command]
async fn drive_list_folders(
    state: State<'_, AppState>,
    scope: String,
) -> Result<DriveFoldersPayload, String> {
    let ws_id = state
        .store
        .lock()
        .unwrap()
        .settings
        .drive_workspace_folder_id
        .clone();
    let token = google_auth::get_valid_access_token().await?;
    let (root, folders) = google_drive::list_drive_folders(&token, &scope, &ws_id).await?;
    Ok(DriveFoldersPayload { root, folders })
}

#[tauri::command]
async fn drive_create_folder(
    state: State<'_, AppState>,
    name: String,
    parent_id: Option<String>,
) -> Result<DriveFolder, String> {
    let ws_id = state
        .store
        .lock()
        .unwrap()
        .settings
        .drive_workspace_folder_id
        .clone();
    let token = google_auth::get_valid_access_token().await?;
    google_drive::create_drive_folder(&token, &name, parent_id.as_deref(), &ws_id).await
}

#[tauri::command]
async fn drive_set_workspace_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    folder_input: String,
) -> Result<AppStoreData, String> {
    let clean_id = google_drive::extract_drive_folder_id(&folder_input);
    // Validate accessibility immediately if non-empty and user is signed in
    if !clean_id.is_empty() {
        if let Ok(token) = google_auth::get_valid_access_token().await {
            let _ = google_drive::get_folder_metadata(&token, &clean_id).await?;
        }
    }
    let snapshot = {
        let mut s = state.store.lock().unwrap();
        s.settings.drive_workspace_folder_id = clean_id;
        store::save_store(&s)?;
        s.clone()
    };
    broadcast_store(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
async fn drive_get_my_root_folder() -> Result<DriveFolder, String> {
    let token = google_auth::get_valid_access_token().await?;
    google_drive::ensure_root_folder(&token).await
}

#[tauri::command]
async fn drive_list_files(
    state: State<'_, AppState>,
    folder_id: String,
    folder_name: String,
) -> Result<Vec<DriveAssetItem>, String> {
    let downloads_dir = state.store.lock().unwrap().settings.downloads_dir.clone();
    let token = google_auth::get_valid_access_token().await?;
    google_drive::list_drive_files(&token, &folder_id, &folder_name, &downloads_dir).await
}

#[tauri::command]
async fn drive_upload_files(folder_id: String, paths: Vec<String>) -> Result<Vec<String>, String> {
    let token = google_auth::get_valid_access_token().await?;
    let mut uploaded = Vec::new();
    for p in paths {
        let name = google_drive::upload_file_to_drive(&token, &folder_id, &p).await?;
        uploaded.push(name);
    }
    Ok(uploaded)
}

#[tauri::command]
async fn drive_download_file(
    app: AppHandle,
    state: State<'_, AppState>,
    file_id: String,
    file_name: String,
    folder_name: String,
    size_bytes: u64,
) -> Result<String, String> {
    let downloads_dir = state.store.lock().unwrap().settings.downloads_dir.clone();
    let token = google_auth::get_valid_access_token().await?;
    google_drive::download_drive_file_with_progress(
        &app,
        &token,
        &file_id,
        &file_name,
        &folder_name,
        size_bytes,
        &downloads_dir,
    )
    .await
}

#[tauri::command]
async fn drive_drag_asset(
    app: AppHandle,
    state: State<'_, AppState>,
    file_id: String,
    file_name: String,
    folder_name: String,
    size_bytes: u64,
) -> Result<DriveDragResult, String> {
    let downloads_dir = state.store.lock().unwrap().settings.downloads_dir.clone();
    let expected = google_drive::resolve_download_path(&downloads_dir, &folder_name, &file_name);

    let already_cached = expected.exists()
        && std::fs::metadata(&expected)
            .map(|m| m.len() > 0 && (size_bytes == 0 || m.len() == size_bytes))
            .unwrap_or(false);

    let local_path = if already_cached {
        expected.to_string_lossy().to_string()
    } else {
        let token = google_auth::get_valid_access_token().await?;
        google_drive::download_drive_file_with_progress(
            &app,
            &token,
            &file_id,
            &file_name,
            &folder_name,
            size_bytes,
            &downloads_dir,
        )
        .await?
    };

    // If file was already cached OR user is still holding the left mouse button right as download finished,
    // immediately hand off seamlessly into Windows native OLE DoDragDrop!
    if already_cached || win32_apps::is_left_mouse_down() {
        let drag_status = run_native_drag_internal(&app, vec![local_path.clone()])?;
        Ok(DriveDragResult {
            status: drag_status,
            local_path,
        })
    } else {
        Ok(DriveDragResult {
            status: "downloaded_ready".to_string(),
            local_path,
        })
    }
}

#[tauri::command]
async fn drive_trash_file(file_id: String) -> Result<(), String> {
    let token = google_auth::get_valid_access_token().await?;
    google_drive::trash_drive_file(&token, &file_id).await
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    open::that(url).map_err(|e| e.to_string())
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("explorer")
            .args(["/select,", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let _ = std::fs::create_dir_all(&path);
        Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn spawn_foreground_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last_proc = String::new();
        loop {
            std::thread::sleep(Duration::from_millis(350));
            #[cfg(windows)]
            if let Some((proc_name, display_name, window_title)) = win32_apps::get_foreground_app() {
                let proc_lower = proc_name.to_lowercase();
                if proc_lower != last_proc {
                    last_proc = proc_lower.clone();
                    let payload = ActiveAppPayload {
                        process_name: proc_name.clone(),
                        display_name: display_name.clone(),
                        window_title: window_title.clone(),
                    };

                    let state = app.state::<AppState>();
                    *state.last_active_app.lock().unwrap() = Some(payload.clone());
                    let _ = app.emit("active-app-changed", payload);

                    // Check matching app rule
                    let (auto_switch_global, matched_col, is_expanded) = {
                        let s = state.store.lock().unwrap();
                        let rule = s
                            .app_rules
                            .iter()
                            .find(|r| r.process_name.to_lowercase() == proc_lower);
                        let col = rule.and_then(|r| {
                            if r.auto_switch {
                                r.collection_id.clone()
                            } else {
                                None
                            }
                        });
                        (
                            s.settings.auto_switch_by_app,
                            col,
                            state.is_expanded.load(Ordering::SeqCst),
                        )
                    };

                    if auto_switch_global {
                        if let Some(cid) = matched_col {
                            let _ = app.emit(
                                "auto-switch-collection",
                                AutoSwitchPayload {
                                    collection_id: cid,
                                    process_name: proc_name,
                                    display_name,
                                },
                            );
                        }
                    }

                    // Apply hide_edge_pill preference when collapsed
                    if !is_expanded && !state.is_dragging.load(Ordering::SeqCst) {
                        let h = app.clone();
                        let _ = app.run_on_main_thread(move || collapse_to_pill_internal(&h));
                    }
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_store = store::load_store();
    let initial_hotkey_enabled = initial_store.settings.hotkey_enabled;
    let initial_hotkey = initial_store.settings.hotkey.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState {
            store: Mutex::new(initial_store),
            last_active_app: Mutex::new(None),
            is_expanded: AtomicBool::new(false),
            is_dragging: AtomicBool::new(false),
            is_pinned_open: AtomicBool::new(false),
            registered_hotkey: Mutex::new(None),
        })
        .setup(move |app| {
            let handle = app.handle().clone();

            // Register initial global hotkey
            if let Err(err) = register_global_hotkey(&handle, initial_hotkey_enabled, &initial_hotkey) {
                eprintln!("Hotkey warning: {err}");
            }

            // Setup System Tray
            let toggle_item = MenuItem::with_id(app, "toggle", "Toggle 1dropper Shelf", true, None::<&str>)?;
            let settings_item = MenuItem::with_id(app, "settings", "Settings & Open Apps...", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit 1dropper", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle_item, &settings_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("1dropper — Asset Shelf")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle" => {
                        let st = app.state::<AppState>();
                        let expanded = st.is_expanded.load(Ordering::SeqCst);
                        let h = app.clone();
                        let _ = app.run_on_main_thread(move || {
                            if expanded {
                                collapse_to_pill_internal(&h);
                            } else {
                                expand_drawer_internal(&h, "hotkey");
                            }
                        });
                    }
                    "settings" => {
                        if let Some(win) = app.get_webview_window("settings") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        let st = app.state::<AppState>();
                        let expanded = st.is_expanded.load(Ordering::SeqCst);
                        let h = app.clone();
                        let _ = app.run_on_main_thread(move || {
                            if expanded {
                                collapse_to_pill_internal(&h);
                            } else {
                                expand_drawer_internal(&h, "hotkey");
                            }
                        });
                    }
                })
                .build(app)?;

            // Keep Settings window reusable: hide on close instead of destroying
            if let Some(settings_win) = app.get_webview_window("settings") {
                let sw = settings_win.clone();
                settings_win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = sw.hide();
                    }
                });
            }

            // Dock main window cleanly as collapsed edge pill on launch
            collapse_to_pill_internal(&handle);

            // Start active foreground app watcher
            spawn_foreground_watcher(handle);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_store,
            update_settings,
            add_assets,
            remove_asset,
            toggle_pin_asset,
            rename_asset,
            move_asset_collection,
            create_collection,
            update_collection,
            delete_collection,
            list_open_apps,
            get_active_app,
            upsert_app_rule,
            delete_app_rule,
            expand_shelf,
            collapse_shelf,
            force_collapse_shelf,
            set_pinned_open,
            set_shelf_focusable,
            start_file_drag,
            open_settings_window,
            get_google_auth_status,
            save_google_oauth_config,
            start_google_login,
            google_sign_out,
            drive_list_folders,
            drive_create_folder,
            drive_set_workspace_folder,
            drive_get_my_root_folder,
            drive_list_files,
            drive_upload_files,
            drive_download_file,
            drive_drag_asset,
            drive_trash_file,
            open_external_url,
            reveal_in_explorer,
            open_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 1dropper");
}
