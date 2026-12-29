import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import {
  AppWindow,
  ArrowDownToLine,
  Cloud,
  Copy,
  ExternalLink,
  EyeOff,
  FolderOpen,
  HardDrive,
  KeyRound,
  Keyboard,
  Layers,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  ActiveAppPayload,
  AppRule,
  AppSettings,
  AppStoreData,
  DriveFolder,
  GoogleAuthStatus,
  OpenAppInfo,
} from "../types";

type TabId = "apps" | "google" | "triggers" | "storage";

const COLOR_SWATCHES = [
  "#EF233C",
  "#F43F5E",
  "#F97316",
  "#F59E0B",
  "#10B981",
  "#06B6D4",
  "#8B5CF6",
  "#EC4899",
];

const HOTKEY_PRESETS = [
  "Alt+Space",
  "Alt+D",
  "Ctrl+Shift+D",
  "Ctrl+Alt+Space",
  "Alt+Q",
];

export function SettingsView() {
  const [tab, setTab] = useState<TabId>("apps");
  const [store, setStore] = useState<AppStoreData | null>(null);
  const [openApps, setOpenApps] = useState<OpenAppInfo[]>([]);
  const [activeApp, setActiveApp] = useState<ActiveAppPayload | null>(null);
  const [scanning, setScanning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // New collection form
  const [newColName, setNewColName] = useState("");
  const [newColColor, setNewColColor] = useState(COLOR_SWATCHES[0]);

  // Custom hotkey recorder
  const [recordingHotkey, setRecordingHotkey] = useState(false);

  // Google OAuth state
  const [googleAuth, setGoogleAuth] = useState<GoogleAuthStatus | null>(null);
  const [clientIdDraft, setClientIdDraft] = useState("");
  const [clientSecretDraft, setClientSecretDraft] = useState("");
  const [showOauthConfig, setShowOauthConfig] = useState(true);
  const [googleLoading, setGoogleLoading] = useState(false);

  // Team Workspace Folder ID state
  const [workspaceInput, setWorkspaceInput] = useState("");
  const [workspaceSaving, setWorkspaceSaving] = useState(false);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 2600);
  };

  const scanOpenApps = async () => {
    setScanning(true);
    try {
      const list = await invoke<OpenAppInfo[]>("list_open_apps");
      setOpenApps(list);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    invoke<AppStoreData>("get_store").then((data) => {
      setStore(data);
      setWorkspaceInput(data.settings.driveWorkspaceFolderId || "");
    });
    invoke<ActiveAppPayload | null>("get_active_app").then((a) => {
      if (a) setActiveApp(a);
    });
    invoke<GoogleAuthStatus>("get_google_auth_status").then((auth) => {
      setGoogleAuth(auth);
      setClientIdDraft(auth.clientId);
      setShowOauthConfig(!auth.hasOauthConfig);
    });
    scanOpenApps();

    const unlistenStore = listen<AppStoreData>("store-updated", (e) => setStore(e.payload));
    const unlistenActive = listen<ActiveAppPayload>("active-app-changed", (e) => {
      setActiveApp(e.payload);
    });
    const unlistenGoogle = listen<GoogleAuthStatus>("google-auth-changed", (e) => {
      setGoogleAuth(e.payload);
      setClientIdDraft(e.payload.clientId);
      if (e.payload.signedIn) setShowOauthConfig(false);
    });
    const unlistenNav = listen<string>("settings-navigate", (e) => {
      if (e.payload === "apps" || e.payload === "google" || e.payload === "triggers" || e.payload === "storage") {
        setTab(e.payload);
      }
    });

    const onFocus = () => {
      scanOpenApps();
    };
    window.addEventListener("focus", onFocus);

    return () => {
      unlistenStore.then((fn) => fn());
      unlistenActive.then((fn) => fn());
      unlistenGoogle.then((fn) => fn());
      unlistenNav.then((fn) => fn());
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  // Custom Hotkey Key Recorder
  useEffect(() => {
    if (!recordingHotkey || !store) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingHotkey(false);
        return;
      }
      const ignored = ["Control", "Alt", "Shift", "Meta"];
      if (ignored.includes(e.key)) return;

      const parts: string[] = [];
      if (e.ctrlKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      if (parts.length === 0) {
        flashStatus("Gunakan minimal 1 modifier (Alt / Ctrl / Shift).");
        return;
      }

      let keyName = e.code.startsWith("Key")
        ? e.code.slice(3)
        : e.code === "Space"
        ? "Space"
        : e.key.length === 1
        ? e.key.toUpperCase()
        : e.key;

      const combo = [...parts, keyName].join("+");
      setRecordingHotkey(false);
      saveSettings({ ...store.settings, hotkey: combo });
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingHotkey, store]);

  const saveSettings = async (next: AppSettings) => {
    try {
      const updated = await invoke<AppStoreData>("update_settings", { settings: next });
      setStore(updated);
      flashStatus("Settings disimpan.");
    } catch (err) {
      flashStatus(`Error: ${String(err)}`);
    }
  };

  const findRule = (processName: string): AppRule | undefined => {
    const key = processName.toLowerCase();
    return store?.appRules.find((r) => r.processName.toLowerCase() === key);
  };

  const updateAppRule = async (
    processName: string,
    displayName: string,
    patch: Partial<AppRule>
  ) => {
    const existing = findRule(processName);
    const merged: AppRule = {
      processName,
      displayName: existing?.displayName ?? displayName,
      collectionId: existing?.collectionId ?? null,
      autoSwitch: existing?.autoSwitch ?? true,
      hideEdgePill: existing?.hideEdgePill ?? false,
      ...patch,
    };
    const updated = await invoke<AppStoreData>("upsert_app_rule", { rule: merged });
    setStore(updated);
    flashStatus(`Rule untuk ${merged.displayName} tersimpan.`);
  };

  const removeAppRule = async (processName: string) => {
    const updated = await invoke<AppStoreData>("delete_app_rule", { processName });
    setStore(updated);
    flashStatus("Rule dihapus.");
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    const updated = await invoke<AppStoreData>("create_collection", {
      name: newColName.trim(),
      color: newColColor,
      icon: "folder",
    });
    setStore(updated);
    setNewColName("");
    flashStatus("Collection baru dibuat.");
  };

  const handlePickVaultFolder = async () => {
    if (!store) return;
    const picked = await openFolderDialog({
      directory: true,
      multiple: false,
      title: "Pilih folder Vault permanen untuk aset 1dropper",
    });
    if (typeof picked === "string" && picked.length > 0) {
      await saveSettings({ ...store.settings, vaultDir: picked });
    }
  };

  const handlePickDownloadsFolder = async () => {
    if (!store) return;
    const picked = await openFolderDialog({
      directory: true,
      multiple: false,
      title: "Pilih folder downloads untuk aset Google Drive 1dropper",
    });
    if (typeof picked === "string" && picked.length > 0) {
      await saveSettings({ ...store.settings, downloadsDir: picked });
    }
  };

  const handleSaveOauthConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientIdDraft.trim()) {
      flashStatus("Masukkan Google OAuth Client ID terlebih dahulu.");
      return;
    }
    try {
      const updated = await invoke<GoogleAuthStatus>("save_google_oauth_config", {
        clientId: clientIdDraft.trim(),
        clientSecret: clientSecretDraft.trim() || null,
      });
      setGoogleAuth(updated);
      setClientSecretDraft("");
      setShowOauthConfig(false);
      flashStatus("Google OAuth Client ID tersimpan. Sekarang kamu bisa Sign in with Google!");
    } catch (err) {
      flashStatus(`Error: ${String(err)}`);
    }
  };

  const handleGoogleLogin = async () => {
    if (!googleAuth?.hasOauthConfig) {
      setShowOauthConfig(true);
      flashStatus("Isi & simpan Google OAuth Desktop Client ID dulu ya.");
      return;
    }
    setGoogleLoading(true);
    try {
      const updated = await invoke<GoogleAuthStatus>("start_google_login");
      setGoogleAuth(updated);
      flashStatus(`Login berhasil sebagai ${updated.user?.email ?? "Gmail"}!`);
    } catch (err) {
      flashStatus(`Login gagal: ${String(err)}`);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      const updated = await invoke<GoogleAuthStatus>("google_sign_out");
      setGoogleAuth(updated);
      flashStatus("Berhasil Sign Out dari Gmail. Mode otomatis kembali ke Local.");
    } catch (err) {
      flashStatus(`Error: ${String(err)}`);
    }
  };

  const handleSaveWorkspaceFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    setWorkspaceSaving(true);
    try {
      const updated = await invoke<AppStoreData>("drive_set_workspace_folder", {
        folderInput: workspaceInput.trim(),
      });
      setStore(updated);
      setWorkspaceInput(updated.settings.driveWorkspaceFolderId);
      flashStatus(
        updated.settings.driveWorkspaceFolderId
          ? "Default Team Workspace berhasil tersimpan & terverifikasi!"
          : "Workspace dikembalikan ke My Drive / 1dropper pribadi."
      );
    } catch (err) {
      flashStatus(String(err));
    } finally {
      setWorkspaceSaving(false);
    }
  };

  const handleUseMyFolderAndCopyLink = async () => {
    setWorkspaceSaving(true);
    try {
      const root = await invoke<DriveFolder>("drive_get_my_root_folder");
      const link = root.webViewLink || `https://drive.google.com/drive/folders/${root.id}`;
      const updated = await invoke<AppStoreData>("drive_set_workspace_folder", {
        folderInput: root.id,
      });
      setStore(updated);
      setWorkspaceInput(root.id);
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(link).catch(() => {});
      }
      flashStatus(`Folder ID "${root.name}" aktif & link sudah dicopy! Tinggal Share di Google Drive.`);
    } catch (err) {
      flashStatus(String(err));
    } finally {
      setWorkspaceSaving(false);
    }
  };

  const appWindow = getCurrentWindow();

  if (!store) {
    return (
      <div className="settings-app" style={{ alignItems: "center", justifyContent: "center" }}>
        Loading...
      </div>
    );
  }

  return (
    <div className="settings-app">
      {/* Custom Frameless Titlebar */}
      <div className="settings-titlebar" data-tauri-drag-region>
        <div className="brand-group" data-tauri-drag-region>
          <div className="brand-mark">
            <ArrowDownToLine size={13} color="#ffffff" strokeWidth={2.6} />
          </div>
          <div className="brand-title" data-tauri-drag-region>
            <span>1</span>dropper <span style={{ color: "#646473", fontWeight: 500 }}>· Settings</span>
          </div>
        </div>
        <div className="header-actions">
          <button className="icon-btn" onClick={() => appWindow.minimize()} title="Minimize">
            <Minus size={14} />
          </button>
          <button className="icon-btn" onClick={() => appWindow.hide()} title="Tutup Settings">
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="settings-body">
        {/* Left Navigation */}
        <aside className="settings-sidebar">
          <button
            className={`nav-tab ${tab === "apps" ? "active" : ""}`}
            onClick={() => setTab("apps")}
          >
            <AppWindow size={15} />
            Open Apps & Rules
          </button>
          <button
            className={`nav-tab ${tab === "google" ? "active" : ""}`}
            onClick={() => setTab("google")}
          >
            <Cloud size={15} />
            <span style={{ flex: 1 }}>Google Drive</span>
            {googleAuth?.signedIn && <span className="online-dot" />}
          </button>
          <button
            className={`nav-tab ${tab === "triggers" ? "active" : ""}`}
            onClick={() => setTab("triggers")}
          >
            <Sliders size={15} />
            Edge & Hotkey
          </button>
          <button
            className={`nav-tab ${tab === "storage" ? "active" : ""}`}
            onClick={() => setTab("storage")}
          >
            <Layers size={15} />
            Collections & Vault
          </button>

          <div style={{ marginTop: "auto", paddingTop: 12, borderTop: "1px solid #1b1b24" }}>
            <div style={{ fontSize: 11, color: "#646473", lineHeight: 1.5, padding: "0 4px" }}>
              <strong style={{ color: "#f5f5f7" }}>Tips Editing:</strong>
              <br />
              Tarik aset dari 1dropper langsung ke timeline atau canvas. File selalu mode{" "}
              <span style={{ color: "#ef233c" }}>COPY</span> sehingga file asli aman.
            </div>
          </div>
        </aside>

        {/* Main Panel Content */}
        <main className="settings-content">
          {statusMsg && <div className="status-banner">{statusMsg}</div>}

          {/* =================================================
              TAB 1: OPEN APPS & CONTEXT-AWARE RULES
             ================================================= */}
          {tab === "apps" && (
            <>
              <div className="section-heading">
                <div>
                  <h2>Open Apps & Auto-Switch</h2>
                  <p>
                    Deteksi aplikasi window yang sedang terbuka, lalu atur collection otomatis atau
                    sembunyikan edge pill per aplikasi.
                  </p>
                </div>
                <button className="btn-crimson" onClick={scanOpenApps} disabled={scanning}>
                  <RefreshCw size={13} className={scanning ? "spin" : ""} />
                  {scanning ? "Scanning..." : "Refresh Open Apps"}
                </button>
              </div>

              <div className="panel-card">
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Auto-Switch Collection Berdasarkan App Aktif</div>
                    <div className="setting-sub">
                      Saat kamu pindah ke Premiere, CapCut, atau Photoshop, 1dropper otomatis ganti
                      tab koleksi asetnya.
                    </div>
                  </div>
                  <button
                    className={`toggle ${store.settings.autoSwitchByApp ? "on" : ""}`}
                    onClick={() =>
                      saveSettings({
                        ...store.settings,
                        autoSwitchByApp: !store.settings.autoSwitchByApp,
                      })
                    }
                  />
                </div>
                {activeApp && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "#a1a1b0",
                      padding: "8px 10px",
                      borderRadius: 8,
                      background: "#121217",
                      border: "1px solid #22222d",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span className="active-app-dot" />
                    <span>
                      Terakhir aktif: <strong style={{ color: "#fff" }}>{activeApp.displayName}</strong>{" "}
                      <span style={{ color: "#646473" }}>({activeApp.processName})</span>
                    </span>
                  </div>
                )}
              </div>

              {/* Currently Open Windows Scanner */}
              <div className="panel-card">
                <div className="panel-card-title">
                  <span>Aplikasi Window yang Sedang Terbuka ({openApps.length})</span>
                  <span style={{ fontSize: 10.5, fontWeight: 500, color: "#646473" }}>
                    Pilih collection untuk langsung binding
                  </span>
                </div>

                {openApps.length === 0 ? (
                  <div style={{ color: "#646473", fontSize: 12, padding: "10px 0" }}>
                    Tidak ada window aplikasi lain yang terdeteksi. Buka editor kamu lalu klik
                    Refresh.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {openApps.map((app) => {
                      const rule = findRule(app.processName);
                      return (
                        <div
                          key={app.processName}
                          className={`open-app-row ${app.isActive ? "is-active" : ""}`}
                        >
                          <div className="app-meta-col">
                            <div className="app-title-line">
                              <span className="app-name">{app.displayName}</span>
                              {app.isActive && <span className="badge-live">ACTIVE</span>}
                              <span style={{ fontSize: 11, color: "#646473" }}>
                                {app.processName}
                              </span>
                            </div>
                            <div className="app-subline" title={app.windowTitle}>
                              {app.windowTitle}
                            </div>
                          </div>

                          <div className="app-controls">
                            <select
                              className="select-dark"
                              value={rule?.collectionId ?? ""}
                              onChange={(e) => {
                                const val = e.target.value || null;
                                updateAppRule(app.processName, app.displayName, {
                                  collectionId: val,
                                  autoSwitch: val ? true : false,
                                });
                              }}
                            >
                              <option value="">— No Auto-Switch —</option>
                              {store.collections.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>

                            <button
                              className={`chip-toggle ${rule?.hideEdgePill ? "active" : ""}`}
                              onClick={() =>
                                updateAppRule(app.processName, app.displayName, {
                                  hideEdgePill: !(rule?.hideEdgePill ?? false),
                                })
                              }
                              title="Sembunyikan edge pill saat aplikasi ini aktif (cocok untuk game / fullscreen)"
                            >
                              <EyeOff size={12} />
                              Hide Pill
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Saved Rules List */}
              {store.appRules.length > 0 && (
                <div className="panel-card">
                  <div className="panel-card-title">
                    <span>Saved App Rules ({store.appRules.length})</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {store.appRules.map((rule) => (
                      <div key={rule.processName} className="open-app-row">
                        <div className="app-meta-col">
                          <div className="app-title-line">
                            <span className="app-name">{rule.displayName}</span>
                            <span style={{ fontSize: 11, color: "#646473" }}>
                              {rule.processName}
                            </span>
                          </div>
                        </div>
                        <div className="app-controls">
                          <select
                            className="select-dark"
                            value={rule.collectionId ?? ""}
                            onChange={(e) => {
                              const val = e.target.value || null;
                              updateAppRule(rule.processName, rule.displayName, {
                                collectionId: val,
                                autoSwitch: val ? true : false,
                              });
                            }}
                          >
                            <option value="">— None —</option>
                            {store.collections.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <button
                            className={`chip-toggle ${rule.hideEdgePill ? "active" : ""}`}
                            onClick={() =>
                              updateAppRule(rule.processName, rule.displayName, {
                                hideEdgePill: !rule.hideEdgePill,
                              })
                            }
                          >
                            <EyeOff size={12} />
                            Hide Pill
                          </button>
                          <button
                            className="icon-btn"
                            onClick={() => removeAppRule(rule.processName)}
                            title="Hapus rule"
                          >
                            <Trash2 size={14} color="#fb7185" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* =================================================
              TAB 2: GOOGLE DRIVE & GMAIL LOGIN (ONLINE MODE)
             ================================================= */}
          {tab === "google" && (
            <>
              <div className="section-heading">
                <div>
                  <h2>Google Drive & Login Gmail</h2>
                  <p>
                    Login dengan akun Gmail untuk sharing aset via Google Drive. Toggle bisa
                    dimatikan kapan saja untuk kembali ke aset Local.
                  </p>
                </div>
              </div>

              {/* Online / Local Toggle Card */}
              <div className="panel-card">
                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Mode Online (Google Drive Sync)</div>
                    <div className="setting-sub">
                      <strong>ON</strong> = buka aset dari Google Drive · <strong>OFF</strong> =
                      buka aset Local di PC kamu.
                    </div>
                  </div>
                  <button
                    className={`toggle ${store.settings.onlineMode ? "on" : ""}`}
                    onClick={() =>
                      saveSettings({
                        ...store.settings,
                        onlineMode: !store.settings.onlineMode,
                      })
                    }
                  />
                </div>
              </div>

              {/* Gmail Account Status / Login Card */}
              <div className="panel-card">
                <div className="panel-card-title">
                  <span>Akun Gmail</span>
                  <button
                    className="chip-toggle"
                    onClick={() => setShowOauthConfig((v) => !v)}
                  >
                    <KeyRound size={11} />
                    {showOauthConfig ? "Sembunyikan OAuth Config" : "Edit OAuth Client ID"}
                  </button>
                </div>

                {googleAuth?.signedIn && googleAuth.user ? (
                  <div className="google-profile-card">
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      {googleAuth.user.picture ? (
                        <img
                          src={googleAuth.user.picture}
                          alt={googleAuth.user.name}
                          className="avatar-circle"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="avatar-circle">
                          {googleAuth.user.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                          <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                            {googleAuth.user.name}
                          </span>
                          <span className="badge-live">CONNECTED</span>
                        </div>
                        <div style={{ fontSize: 12, color: "#a1a1b0", marginTop: 2 }}>
                          {googleAuth.user.email}
                        </div>
                      </div>
                    </div>
                    <button className="btn-secondary" onClick={handleGoogleSignOut}>
                      <LogOut size={13} color="#fb7185" />
                      Sign Out
                    </button>
                  </div>
                ) : (
                  <div className="setting-row">
                    <div className="setting-info">
                      <div className="setting-label">Belum Login Gmail</div>
                      <div className="setting-sub">
                        Login aman via browser default (OAuth 2.0 PKCE) dengan akses Google Drive.
                      </div>
                    </div>
                    <button
                      className="btn-crimson"
                      onClick={handleGoogleLogin}
                      disabled={googleLoading}
                    >
                      {googleLoading ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <LogIn size={14} />
                      )}
                      {googleLoading ? "Menunggu browser..." : "Sign in with Google"}
                    </button>
                  </div>
                )}
              </div>

              {/* OAuth Desktop Credentials Setup */}
              {showOauthConfig && (
                <div className="panel-card">
                  <div className="panel-card-title">
                    <span>Google Cloud OAuth Desktop Credentials</span>
                    <button
                      className="chip-toggle"
                      onClick={() =>
                        invoke("open_external_url", {
                          url: "https://console.cloud.google.com/apis/credentials",
                        })
                      }
                    >
                      <ExternalLink size={11} />
                      Buka Google Cloud Console
                    </button>
                  </div>

                  <form
                    onSubmit={handleSaveOauthConfig}
                    style={{ display: "flex", flexDirection: "column", gap: 10 }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <label style={{ fontSize: 11.5, color: "#a1a1b0" }}>
                        OAuth Client ID (tipe: Desktop App)
                      </label>
                      <input
                        type="text"
                        className="input-dark"
                        placeholder="xxxx-xxxx.apps.googleusercontent.com"
                        value={clientIdDraft}
                        onChange={(e) => setClientIdDraft(e.target.value)}
                      />
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <label style={{ fontSize: 11.5, color: "#a1a1b0" }}>
                        Client Secret{" "}
                        <span style={{ color: "#646473" }}>
                          {googleAuth?.hasClientSecret
                            ? "(sudah tersimpan — kosongkan jika tidak ingin mengubah)"
                            : "(diambil dari OAuth Desktop App di Google Cloud Console)"}
                        </span>
                      </label>
                      <input
                        type="password"
                        className="input-dark"
                        placeholder={
                          googleAuth?.hasClientSecret ? "••••••••••••" : "GOCSPX-..."
                        }
                        value={clientSecretDraft}
                        onChange={(e) => setClientSecretDraft(e.target.value)}
                      />
                    </div>

                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <button type="submit" className="btn-crimson">
                        Simpan Kredensial OAuth
                      </button>
                    </div>
                  </form>

                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "#111116",
                      border: "1px solid #20202b",
                    }}
                  >
                    <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 4 }}>
                      Cara Cepat Setup (Gratis, ~2 menit):
                    </div>
                    <ol className="step-list">
                      <li>
                        Buka <strong>Google Cloud Console</strong> → buat project baru (misal{" "}
                        <code>1dropper</code>) lalu aktifkan <strong>Google Drive API</strong>.
                      </li>
                      <li>
                        Di <strong>OAuth Consent Screen</strong>, pilih <strong>External</strong> →
                        tambahkan email Gmail kamu (dan tim) di daftar <strong>Test Users</strong>.
                      </li>
                      <li>
                        Buka <strong>Credentials → Create Credentials → OAuth Client ID</strong> →
                        pilih tipe <strong>Desktop app</strong>.
                      </li>
                      <li>
                        Copy <strong>Client ID</strong> & <strong>Client Secret</strong> ke form di
                        atas → klik <strong>Simpan</strong> → klik{" "}
                        <strong>Sign in with Google</strong>.
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {/* Default Team Workspace Folder Card (Pola 1) */}
              <div className="panel-card">
                <div className="panel-card-title">
                  <span>
                    <Link2 size={12} style={{ marginRight: 5, verticalAlign: "-1px" }} />
                    Default Team Workspace Folder
                  </span>
                  {store.settings.driveWorkspaceFolderId && (
                    <span className="badge-live">SHARED WORKSPACE</span>
                  )}
                </div>

                <div className="setting-sub" style={{ lineHeight: 1.5 }}>
                  Paste <strong>Link Folder Google Drive</strong> (atau Folder ID) agar semua
                  anggota tim yang login pakai akun Gmail masing-masing langsung otomatis membuka
                  folder <strong>1dropper</strong> bersama ini sebagai default!
                </div>

                <form
                  onSubmit={handleSaveWorkspaceFolder}
                  style={{ display: "flex", gap: 8, alignItems: "center" }}
                >
                  <input
                    type="text"
                    className="input-dark"
                    style={{ flex: 1 }}
                    placeholder="https://drive.google.com/drive/folders/1AbCdEf... atau Folder ID"
                    value={workspaceInput}
                    onChange={(e) => setWorkspaceInput(e.target.value)}
                  />
                  <button type="submit" className="btn-crimson" disabled={workspaceSaving}>
                    {workspaceSaving ? <Loader2 size={13} className="spin" /> : "Simpan"}
                  </button>
                  {store.settings.driveWorkspaceFolderId && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={workspaceSaving}
                      onClick={async () => {
                        setWorkspaceSaving(true);
                        try {
                          const updated = await invoke<AppStoreData>("drive_set_workspace_folder", {
                            folderInput: "",
                          });
                          setStore(updated);
                          setWorkspaceInput("");
                          flashStatus("Kembali ke folder My Drive / 1dropper pribadi.");
                        } finally {
                          setWorkspaceSaving(false);
                        }
                      }}
                    >
                      Reset
                    </button>
                  )}
                </form>

                {googleAuth?.signedIn && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={workspaceSaving}
                      onClick={handleUseMyFolderAndCopyLink}
                    >
                      <Copy size={12} />
                      Pakai Folder 1dropper Saya & Copy Link
                    </button>
                    {store.settings.driveWorkspaceFolderId && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() =>
                          invoke("open_external_url", {
                            url: `https://drive.google.com/drive/folders/${store.settings.driveWorkspaceFolderId}`,
                          })
                        }
                      >
                        <ExternalLink size={12} />
                        Buka & Share di Google Drive
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Downloads Folder Hierarchy Config */}
              <div className="panel-card">
                <div className="panel-card-title">
                  <span>Folder Downloads (Asset dari Google Drive)</span>
                </div>
                <div className="setting-row" style={{ alignItems: "flex-start" }}>
                  <div className="setting-info" style={{ minWidth: 0, flex: 1 }}>
                    <div className="setting-label">
                      <HardDrive size={13} style={{ marginRight: 5, verticalAlign: "-2px" }} />
                      Hierarchy Otomatis: downloads/&lt;Nama Collection&gt;/&lt;file&gt;
                    </div>
                    <div
                      className="setting-sub"
                      style={{ wordBreak: "break-all", color: "#a1a1b0" }}
                    >
                      {store.settings.downloadsDir}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    <button className="btn-secondary" onClick={handlePickDownloadsFolder}>
                      Ganti Folder
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() => invoke("open_folder", { path: store.settings.downloadsDir })}
                    >
                      <FolderOpen size={13} /> Buka
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* =================================================
              TAB 3: EDGE DOCK & GLOBAL HOTKEY
             ================================================= */}
          {tab === "triggers" && (
            <>
              <div className="section-heading">
                <div>
                  <h2>Edge Dock & Global Hotkey</h2>
                  <p>
                    Atur dua cara summon 1dropper biar super cepat dan sama sekali nggak ganggu area
                    editing kamu.
                  </p>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">
                  <span>Edge-Dock Auto-Hide Pill</span>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Aktifkan Edge-Dock Pill</div>
                    <div className="setting-sub">
                      Garis tipis hitam-merah di tepi layar yang terbuka saat di-hover.
                    </div>
                  </div>
                  <button
                    className={`toggle ${store.settings.edgeDockEnabled ? "on" : ""}`}
                    onClick={() =>
                      saveSettings({
                        ...store.settings,
                        edgeDockEnabled: !store.settings.edgeDockEnabled,
                      })
                    }
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Posisi Tepi Layar</div>
                    <div className="setting-sub">Pilih pinggir kanan atau kiri monitor.</div>
                  </div>
                  <div className="segmented">
                    <button
                      className={store.settings.edgeSide === "left" ? "active" : ""}
                      onClick={() => saveSettings({ ...store.settings, edgeSide: "left" })}
                    >
                      Left Edge
                    </button>
                    <button
                      className={store.settings.edgeSide === "right" ? "active" : ""}
                      onClick={() => saveSettings({ ...store.settings, edgeSide: "right" })}
                    >
                      Right Edge
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">
                      Posisi Vertikal ({Math.round(store.settings.edgeYPercent * 100)}%)
                    </div>
                    <div className="setting-sub">
                      Geser agar tidak bentrok dengan scrollbar atau panel kanan editor.
                    </div>
                  </div>
                  <input
                    type="range"
                    className="range-slider"
                    min={15}
                    max={85}
                    value={Math.round(store.settings.edgeYPercent * 100)}
                    onChange={(e) =>
                      saveSettings({
                        ...store.settings,
                        edgeYPercent: Number(e.target.value) / 100,
                      })
                    }
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">
                      Hover Delay ({store.settings.hoverDelayMs} ms)
                    </div>
                    <div className="setting-sub">
                      Jeda singkat sebelum shelf terbuka biar nggak kepencet saat geser mouse cepat.
                    </div>
                  </div>
                  <input
                    type="range"
                    className="range-slider"
                    min={50}
                    max={450}
                    step={10}
                    value={store.settings.hoverDelayMs}
                    onChange={(e) =>
                      saveSettings({
                        ...store.settings,
                        hoverDelayMs: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">
                  <span>Global Hotkey Quick-Summon</span>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Aktifkan Global Hotkey</div>
                    <div className="setting-sub">
                      Panggil shelf dari aplikasi apa pun, lalu otomatis nutup sendiri setelah drag.
                    </div>
                  </div>
                  <button
                    className={`toggle ${store.settings.hotkeyEnabled ? "on" : ""}`}
                    onClick={() =>
                      saveSettings({
                        ...store.settings,
                        hotkeyEnabled: !store.settings.hotkeyEnabled,
                      })
                    }
                  />
                </div>

                <div className="setting-row" style={{ alignItems: "flex-start" }}>
                  <div className="setting-info">
                    <div className="setting-label">Shortcut Aktif: {store.settings.hotkey}</div>
                    <div className="setting-sub">Pilih preset cepat atau rekam tombol sendiri.</div>
                  </div>
                  <button
                    className={recordingHotkey ? "btn-crimson" : "btn-secondary"}
                    onClick={() => setRecordingHotkey(!recordingHotkey)}
                  >
                    <Keyboard size={14} />
                    {recordingHotkey ? "Tekan kombinasi tombol..." : "Record Shortcut"}
                  </button>
                </div>

                <div className="preset-row">
                  {HOTKEY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      className={`chip-toggle ${store.settings.hotkey === preset ? "active" : ""}`}
                      onClick={() => saveSettings({ ...store.settings, hotkey: preset })}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Lokasi Muncul Saat Pakai Hotkey</div>
                    <div className="setting-sub">
                      Muncul tepat di dekat kursor biar drag super pendek, atau tetap di tepi layar.
                    </div>
                  </div>
                  <div className="segmented">
                    <button
                      className={store.settings.hotkeySummonMode === "cursor" ? "active" : ""}
                      onClick={() =>
                        saveSettings({ ...store.settings, hotkeySummonMode: "cursor" })
                      }
                    >
                      Near Cursor
                    </button>
                    <button
                      className={store.settings.hotkeySummonMode === "edge" ? "active" : ""}
                      onClick={() => saveSettings({ ...store.settings, hotkeySummonMode: "edge" })}
                    >
                      Docked Edge
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Auto-Close Setelah Drag Selesai</div>
                    <div className="setting-sub">
                      Begitu kamu drop aset ke editor, 1dropper langsung menutup diri otomatis.
                    </div>
                  </div>
                  <button
                    className={`toggle ${store.settings.autoCloseAfterDrag ? "on" : ""}`}
                    onClick={() =>
                      saveSettings({
                        ...store.settings,
                        autoCloseAfterDrag: !store.settings.autoCloseAfterDrag,
                      })
                    }
                  />
                </div>
              </div>
            </>
          )}

          {/* =================================================
              TAB 3: COLLECTIONS & VAULT STORAGE
             ================================================= */}
          {tab === "storage" && (
            <>
              <div className="section-heading">
                <div>
                  <h2>Collections & Asset Vault</h2>
                  <p>
                    Kelola kategori aset dan lokasi penyimpanan permanen (anti Media Offline di
                    video editor).
                  </p>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">
                  <span>Buat Collection Baru</span>
                </div>
                <form
                  onSubmit={handleCreateCollection}
                  style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}
                >
                  <input
                    type="text"
                    className="input-dark"
                    style={{ flex: 1, minWidth: 170 }}
                    placeholder="Contoh: Klien A, Overlay, Watermark..."
                    value={newColName}
                    onChange={(e) => setNewColName(e.target.value)}
                  />
                  <div className="swatch-row">
                    {COLOR_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`color-swatch ${newColColor === c ? "selected" : ""}`}
                        style={{ background: c }}
                        onClick={() => setNewColColor(c)}
                      />
                    ))}
                  </div>
                  <button type="submit" className="btn-crimson">
                    <Plus size={14} /> Tambah
                  </button>
                </form>

                <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 4 }}>
                  {store.collections.map((col) => {
                    const count = store.assets.filter((a) => a.collectionId === col.id).length;
                    return (
                      <div key={col.id} className="open-app-row">
                        <div className="app-meta-col">
                          <div className="app-title-line">
                            <span
                              className="col-dot"
                              style={{ background: col.color, width: 10, height: 10 }}
                            />
                            <span className="app-name">{col.name}</span>
                            <span style={{ fontSize: 11, color: "#646473" }}>{count} aset</span>
                          </div>
                        </div>
                        <button
                          className="icon-btn"
                          disabled={store.collections.length <= 1}
                          onClick={async () => {
                            try {
                              const updated = await invoke<AppStoreData>("delete_collection", {
                                id: col.id,
                              });
                              setStore(updated);
                              flashStatus(`Collection "${col.name}" dihapus.`);
                            } catch (err) {
                              flashStatus(String(err));
                            }
                          }}
                          title="Hapus collection"
                        >
                          <Trash2 size={14} color="#fb7185" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">
                  <span>Mode Penyimpanan File (Anti Media Offline)</span>
                </div>

                <div className="setting-row">
                  <div className="setting-info">
                    <div className="setting-label">Storage Mode</div>
                    <div className="setting-sub">
                      <strong>Vault</strong> menyalin file ke folder permanen agar tidak pernah
                      Media Offline meski file di Downloads dihapus.
                    </div>
                  </div>
                  <div className="segmented">
                    <button
                      className={store.settings.storageMode === "vault" ? "active" : ""}
                      onClick={() => saveSettings({ ...store.settings, storageMode: "vault" })}
                    >
                      <Sparkles size={11} style={{ marginRight: 4, verticalAlign: "-1px" }} />
                      Vault (Safe)
                    </button>
                    <button
                      className={store.settings.storageMode === "link" ? "active" : ""}
                      onClick={() => saveSettings({ ...store.settings, storageMode: "link" })}
                    >
                      Link Original
                    </button>
                  </div>
                </div>

                <div className="setting-row" style={{ alignItems: "flex-start" }}>
                  <div className="setting-info" style={{ minWidth: 0, flex: 1 }}>
                    <div className="setting-label">
                      <HardDrive size={13} style={{ marginRight: 5, verticalAlign: "-2px" }} />
                      Folder Vault Permanen
                    </div>
                    <div
                      className="setting-sub"
                      style={{ wordBreak: "break-all", color: "#a1a1b0" }}
                    >
                      {store.settings.vaultDir}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    <button className="btn-secondary" onClick={handlePickVaultFolder}>
                      Ganti Folder
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() => invoke("open_folder", { path: store.settings.vaultDir })}
                    >
                      <FolderOpen size={13} /> Buka
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
