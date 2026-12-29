import React, { useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowDownToLine,
  CheckCircle2,
  Cloud,
  CloudDownload,
  Contrast,
  Download,
  ExternalLink,
  File as FileIcon,
  Film,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Loader2,
  LogIn,
  MoreHorizontal,
  Music,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Square,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import type {
  ActiveAppPayload,
  AppStoreData,
  AssetItem,
  AutoSwitchPayload,
  DownloadProgressPayload,
  DrawerStatePayload,
  DriveAssetItem,
  DriveDragResult,
  DriveFolder,
  DriveFoldersPayload,
  GoogleAuthStatus,
} from "../types";

interface ContextMenuState {
  asset: AssetItem;
  x: number;
  y: number;
}

interface DriveContextMenuState {
  asset: DriveAssetItem;
  x: number;
  y: number;
}

export function ShelfView() {
  const [store, setStore] = useState<AppStoreData | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"pill" | "edge" | "hotkey">("pill");
  const [selectedCol, setSelectedCol] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [activeApp, setActiveApp] = useState<ActiveAppPayload | null>(null);
  const [externalDragOver, setExternalDragOver] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [googleAuth, setGoogleAuth] = useState<GoogleAuthStatus | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [downloadPopup, setDownloadPopup] = useState<DownloadProgressPayload | null>(null);

  // Google Drive Explorer state
  const [driveScope, setDriveScope] = useState<"mine" | "shared">("mine");
  const [driveRoot, setDriveRoot] = useState<DriveFolder | null>(null);
  const [driveFolders, setDriveFolders] = useState<DriveFolder[]>([]);
  const [selectedDriveFolderId, setSelectedDriveFolderId] = useState<string>("");
  const [driveFiles, setDriveFiles] = useState<DriveAssetItem[]>([]);
  const [driveLoadingFolders, setDriveLoadingFolders] = useState(false);
  const [driveLoadingFiles, setDriveLoadingFiles] = useState(false);
  const [driveUploading, setDriveUploading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [driveContextMenu, setDriveContextMenu] = useState<DriveContextMenuState | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  const hoverTimerRef = useRef<number | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isPickingFileRef = useRef(false);
  const selectedColRef = useRef<string>("all");
  const storeRef = useRef<AppStoreData | null>(null);
  const expandedRef = useRef(false);
  const drawerModeRef = useRef<"pill" | "edge" | "hotkey">("pill");
  const pinnedOpenRef = useRef(false);
  const contextMenuRef = useRef<ContextMenuState | null>(null);
  const driveContextMenuRef = useRef<DriveContextMenuState | null>(null);
  const renamingIdRef = useRef<string | null>(null);
  const selectedDriveFolderRef = useRef<DriveFolder | null>(null);
  const googleSignedInRef = useRef(false);

  selectedColRef.current = selectedCol;
  storeRef.current = store;
  expandedRef.current = expanded;
  drawerModeRef.current = drawerMode;
  pinnedOpenRef.current = pinnedOpen;
  contextMenuRef.current = contextMenu;
  driveContextMenuRef.current = driveContextMenu;
  renamingIdRef.current = renamingId;
  googleSignedInRef.current = Boolean(googleAuth?.signedIn);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  };

  useEffect(() => {
    invoke<AppStoreData>("get_store").then((data) => {
      setStore(data);
    });
    invoke<ActiveAppPayload | null>("get_active_app").then((app) => {
      if (app) setActiveApp(app);
    });
    invoke<GoogleAuthStatus>("get_google_auth_status").then(setGoogleAuth);

    const unlistenPromises = [
      listen<AppStoreData>("store-updated", (e) => {
        setStore(e.payload);
      }),
      listen<GoogleAuthStatus>("google-auth-changed", (e) => {
        setGoogleAuth(e.payload);
      }),
      listen<DownloadProgressPayload>("download-progress", (e) => {
        setDownloadPopup(e.payload);
        if (e.payload.status === "done") {
          window.setTimeout(() => {
            setDownloadPopup((cur) => (cur?.id === e.payload.id ? null : cur));
          }, 1100);
        }
      }),
      listen<DrawerStatePayload>("drawer-state", (e) => {
        setExpanded(e.payload.expanded);
        setDrawerMode(e.payload.mode);
        if (!e.payload.expanded) {
          setContextMenu(null);
          setRenamingId(null);
          setExternalDragOver(false);
        }
      }),
      listen<ActiveAppPayload>("active-app-changed", (e) => {
        setActiveApp(e.payload);
      }),
      listen<AutoSwitchPayload>("auto-switch-collection", (e) => {
        setSelectedCol(e.payload.collectionId);
        showToast(`Switched for ${e.payload.displayName}`);
      }),
    ];

    // External OS drag-drop INTO 1dropper
    let unlistenDrop: (() => void) | null = null;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const type = event.payload.type;
        if (type === "enter" || type === "over") {
          setExternalDragOver(true);
          if (!expandedRef.current) {
            invoke("expand_shelf", { mode: "edge" });
          }
        } else if (type === "leave") {
          setExternalDragOver(false);
        } else if (type === "drop") {
          setExternalDragOver(false);
          const paths = event.payload.paths;
          if (paths && paths.length > 0) {
            const st = storeRef.current;
            if (st?.settings.onlineMode && googleSignedInRef.current) {
              const targetFolder = selectedDriveFolderRef.current;
              if (!targetFolder) {
                showToast("Pilih atau buat folder Drive dulu untuk upload");
                return;
              }
              setDriveUploading(true);
              showToast(`Uploading ${paths.length} file ke Drive...`);
              invoke<string[]>("drive_upload_files", {
                folderId: targetFolder.id,
                paths,
              })
                .then((names) => {
                  showToast(`Uploaded ${names.length} file ke ${targetFolder.name}`);
                  return invoke<DriveAssetItem[]>("drive_list_files", {
                    folderId: targetFolder.id,
                    folderName: targetFolder.name,
                  }).then(setDriveFiles);
                })
                .catch((err) => showToast(`Upload gagal: ${String(err)}`))
                .finally(() => setDriveUploading(false));
            } else {
              const targetCol =
                selectedColRef.current !== "all"
                  ? selectedColRef.current
                  : st?.collections[0]?.id ?? "col-footer";
              invoke<AssetItem[]>("add_assets", {
                paths,
                collectionId: targetCol,
              }).then((added) => {
                if (added.length > 0) {
                  showToast(`Added ${added.length} asset${added.length > 1 ? "s" : ""}`);
                }
              });
            }
          }
        }
      })
      .then((fn) => {
        unlistenDrop = fn;
      });

    // Keyboard Escape to auto-close in hotkey mode
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (contextMenuRef.current) {
          setContextMenu(null);
          return;
        }
        if (driveContextMenuRef.current) {
          setDriveContextMenu(null);
          return;
        }
        if (renamingIdRef.current) {
          setRenamingId(null);
          return;
        }
        invoke("force_collapse_shelf");
      }
    };

    // Auto-close on blur when summoned via Hotkey (so it closes itself when done!)
    const onBlur = () => {
      if (
        expandedRef.current &&
        drawerModeRef.current === "hotkey" &&
        !pinnedOpenRef.current &&
        !isPickingFileRef.current
      ) {
        invoke("collapse_shelf");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);

    return () => {
      unlistenPromises.forEach((p) => p.then((fn) => fn()));
      if (unlistenDrop) unlistenDrop();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
      if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Close context menus on any outside click
  useEffect(() => {
    if (!contextMenu && !driveContextMenu) return;
    const close = () => {
      setContextMenu(null);
      setDriveContextMenu(null);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [contextMenu, driveContextMenu]);

  const selectedDriveFolder = useMemo(
    () => driveFolders.find((f) => f.id === selectedDriveFolderId) ?? null,
    [driveFolders, selectedDriveFolderId]
  );
  selectedDriveFolderRef.current = selectedDriveFolder;

  const loadDriveFolders = async (scope: "mine" | "shared", preferFolderId?: string) => {
    setDriveLoadingFolders(true);
    setDriveError(null);
    try {
      const payload = await invoke<DriveFoldersPayload>("drive_list_folders", { scope });
      setDriveRoot(payload.root);
      setDriveFolders(payload.folders);
      const nextId =
        preferFolderId && payload.folders.some((f) => f.id === preferFolderId)
          ? preferFolderId
          : payload.folders.some((f) => f.id === selectedDriveFolderId)
          ? selectedDriveFolderId
          : payload.folders[0]?.id ?? "";
      setSelectedDriveFolderId(nextId);
      if (!nextId) {
        setDriveFiles([]);
      }
    } catch (err) {
      setDriveError(String(err));
      setDriveFolders([]);
      setDriveFiles([]);
    } finally {
      setDriveLoadingFolders(false);
    }
  };

  const loadDriveFiles = async (folder: DriveFolder) => {
    setDriveLoadingFiles(true);
    setDriveError(null);
    try {
      const list = await invoke<DriveAssetItem[]>("drive_list_files", {
        folderId: folder.id,
        folderName: folder.name,
      });
      setDriveFiles(list);
    } catch (err) {
      setDriveError(String(err));
    } finally {
      setDriveLoadingFiles(false);
    }
  };

  // Auto-load Drive folders whenever Online Mode + Signed In + Scope + Workspace ID changes
  useEffect(() => {
    if (store?.settings.onlineMode && googleAuth?.signedIn) {
      loadDriveFolders(driveScope);
    }
  }, [
    store?.settings.onlineMode,
    googleAuth?.signedIn,
    driveScope,
    store?.settings.driveWorkspaceFolderId,
  ]);

  // Auto-load Drive files whenever selected folder changes
  useEffect(() => {
    if (store?.settings.onlineMode && googleAuth?.signedIn && selectedDriveFolder) {
      loadDriveFiles(selectedDriveFolder);
    }
  }, [store?.settings.onlineMode, googleAuth?.signedIn, selectedDriveFolder?.id]);

  const filteredDriveFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return driveFiles;
    return driveFiles.filter(
      (f) => f.name.toLowerCase().includes(q) || f.ext.toLowerCase().includes(q)
    );
  }, [driveFiles, search]);

  const filteredAssets = useMemo(() => {
    if (!store) return [];
    const q = search.trim().toLowerCase();
    return store.assets
      .filter((a) => {
        if (selectedCol !== "all" && a.collectionId !== selectedCol) return false;
        if (!q) return true;
        return a.name.toLowerCase().includes(q) || a.ext.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.addedAt - a.addedAt;
      });
  }, [store, selectedCol, search]);

  const activeCollectionName = useMemo(() => {
    if (!store) return "All";
    if (selectedCol === "all") return store.collections[0]?.name ?? "Library";
    return store.collections.find((c) => c.id === selectedCol)?.name ?? "Library";
  }, [store, selectedCol]);

  // --- Edge Pill Hover Handlers ---
  const handlePillEnter = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    const delay = store?.settings.hoverDelayMs ?? 140;
    hoverTimerRef.current = window.setTimeout(() => {
      invoke("expand_shelf", { mode: "edge" });
    }, delay);
  };

  const handlePillLeave = () => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const handlePillClick = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    invoke("expand_shelf", { mode: "edge" });
  };

  // --- Drawer Hover Auto-Collapse (Edge Mode) ---
  const handleDrawerEnter = () => {
    if (leaveTimerRef.current) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const handleDrawerLeave = () => {
    if (
      drawerMode !== "edge" ||
      pinnedOpen ||
      isPickingFileRef.current ||
      contextMenu ||
      driveContextMenu ||
      renamingId ||
      showNewFolderInput ||
      downloadPopup ||
      driveUploading ||
      document.activeElement === searchInputRef.current
    ) {
      return;
    }
    if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = window.setTimeout(() => {
      invoke("collapse_shelf");
    }, 300);
  };

  const handleTogglePinOpen = async () => {
    const next = !pinnedOpen;
    setPinnedOpen(next);
    await invoke("set_pinned_open", { pinned: next });
    showToast(next ? "Drawer pinned open" : "Auto-hide active");
  };

  const handleTogglePreviewBg = async () => {
    if (!store) return;
    const nextBg = store.settings.previewBg === "dark" ? "light" : "dark";
    await invoke("update_settings", {
      settings: { ...store.settings, previewBg: nextBg },
    });
  };

  const handleSetOnlineMode = async (online: boolean) => {
    if (!store) return;
    await invoke("update_settings", {
      settings: { ...store.settings, onlineMode: online },
    });
    showToast(online ? "Mode Online (Google Drive)" : "Mode Local Assets");
  };

  const handleQuickGoogleLogin = async () => {
    if (!googleAuth?.hasOauthConfig) {
      await invoke("open_settings_window", { tab: "google" });
      return;
    }
    setSigningIn(true);
    try {
      const status = await invoke<GoogleAuthStatus>("start_google_login");
      setGoogleAuth(status);
      showToast(`Login berhasil: ${status.user?.email ?? "Gmail"}`);
    } catch (err) {
      showToast(String(err));
    } finally {
      setSigningIn(false);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes <= 0) return "0 B";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleCreateDriveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setCreatingFolder(true);
    try {
      const created = await invoke<DriveFolder>("drive_create_folder", {
        name: trimmed,
        parentId: driveScope === "mine" ? driveRoot?.id ?? null : null,
      });
      setNewFolderName("");
      setShowNewFolderInput(false);
      if (drawerMode === "edge") {
        await invoke("set_shelf_focusable", { focusable: false });
      }
      setDriveScope("mine");
      await loadDriveFolders("mine", created.id);
      showToast(`Folder "${created.name}" dibuat di Google Drive`);
    } catch (err) {
      showToast(`Gagal buat folder: ${String(err)}`);
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleUploadDriveClick = async () => {
    if (!selectedDriveFolder) {
      showToast("Pilih atau buat folder Drive dulu");
      return;
    }
    isPickingFileRef.current = true;
    try {
      const selected = await openFileDialog({
        multiple: true,
        title: `Upload aset ke Google Drive (${selectedDriveFolder.name})`,
        filters: [
          {
            name: "Media & Design Assets",
            extensions: [
              "png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "bmp",
              "mp4", "mov", "webm", "mkv", "avi",
              "mp3", "wav", "ogg", "flac", "m4a",
              "psd", "ai", "mogrt", "cube", "prproj", "ttf", "otf",
            ],
          },
          { name: "All Files", extensions: ["*"] },
        ],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      if (paths.length === 0) return;

      setDriveUploading(true);
      showToast(`Uploading ${paths.length} file ke ${selectedDriveFolder.name}...`);
      const uploaded = await invoke<string[]>("drive_upload_files", {
        folderId: selectedDriveFolder.id,
        paths,
      });
      showToast(`Uploaded ${uploaded.length} file ke Google Drive!`);
      await loadDriveFiles(selectedDriveFolder);
    } catch (err) {
      showToast(`Upload gagal: ${String(err)}`);
    } finally {
      setDriveUploading(false);
      window.setTimeout(() => {
        isPickingFileRef.current = false;
      }, 250);
    }
  };

  const handleDownloadDriveOnly = async (asset: DriveAssetItem) => {
    try {
      const localPath = await invoke<string>("drive_download_file", {
        fileId: asset.id,
        fileName: asset.name,
        folderName: asset.folderName,
        sizeBytes: asset.sizeBytes,
      });
      setDriveFiles((prev) =>
        prev.map((f) =>
          f.id === asset.id ? { ...f, isDownloaded: true, localPath } : f
        )
      );
      showToast(`Tersimpan di downloads/${asset.folderName}`);
    } catch (err) {
      showToast(String(err));
    }
  };

  // --- Seamless Drive Drag OUT (Auto-Download to downloads/<Folder>/ with Realtime Popup) ---
  const handleDriveAssetPointerDown = (e: React.PointerEvent, asset: DriveAssetItem) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input")) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let triggered = false;

    const onMove = (ev: PointerEvent) => {
      if (triggered) return;
      if ((ev.buttons & 1) === 0) {
        cleanup();
        return;
      }
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (dist >= 6) {
        triggered = true;
        cleanup();
        invoke<DriveDragResult>("drive_drag_asset", {
          fileId: asset.id,
          fileName: asset.name,
          folderName: asset.folderName,
          sizeBytes: asset.sizeBytes,
        })
          .then((res) => {
            setDriveFiles((prev) =>
              prev.map((f) =>
                f.id === asset.id
                  ? { ...f, isDownloaded: true, localPath: res.localPath }
                  : f
              )
            );
            if (res.status === "dropped") {
              showToast(`Dropped ${asset.displayName}`);
            } else if (res.status === "downloaded_ready") {
              showToast(`Downloaded! Tarik ${asset.displayName} sekarang`);
            }
          })
          .catch((err) => {
            showToast(String(err));
          });
      }
    };

    const onUp = () => cleanup();

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleAddFilesClick = async () => {
    if (!store) return;
    isPickingFileRef.current = true;
    try {
      const selected = await openFileDialog({
        multiple: true,
        title: "Add assets to 1dropper",
        filters: [
          {
            name: "Media & Design Assets",
            extensions: [
              "png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "bmp",
              "mp4", "mov", "webm", "mkv", "avi",
              "mp3", "wav", "ogg", "flac", "m4a",
              "psd", "ai", "mogrt", "cube", "prproj", "ttf", "otf",
            ],
          },
          { name: "All Files", extensions: ["*"] },
        ],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      if (paths.length === 0) return;
      const targetCol =
        selectedCol !== "all" ? selectedCol : store.collections[0]?.id ?? "col-footer";
      const added = await invoke<AssetItem[]>("add_assets", {
        paths,
        collectionId: targetCol,
      });
      if (added.length > 0) {
        showToast(`Added ${added.length} asset${added.length > 1 ? "s" : ""}`);
      }
    } finally {
      window.setTimeout(() => {
        isPickingFileRef.current = false;
      }, 250);
    }
  };

  // --- Native Win32 OLE Drag OUT ---
  const handleAssetPointerDown = (e: React.PointerEvent, asset: AssetItem) => {
    if (e.button !== 0) return;
    // Ignore clicks on overlay buttons or rename inputs
    if ((e.target as HTMLElement).closest("button, input")) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let triggered = false;

    const onMove = (ev: PointerEvent) => {
      if (triggered) return;
      if ((ev.buttons & 1) === 0) {
        cleanup();
        return;
      }
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (dist >= 6) {
        triggered = true;
        cleanup();
        invoke<string>("start_file_drag", { filePaths: [asset.filePath] })
          .then((res) => {
            if (res === "dropped") {
              showToast(`Dropped ${asset.name}`);
            }
          })
          .catch((err) => {
            showToast(String(err));
          });
      }
    };

    const onUp = () => cleanup();

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleToggleAudio = (e: React.MouseEvent, asset: AssetItem) => {
    e.stopPropagation();
    if (playingAudioId === asset.id) {
      audioRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(convertFileSrc(asset.filePath));
    audio.onended = () => setPlayingAudioId(null);
    audio.play().catch(() => setPlayingAudioId(null));
    audioRef.current = audio;
    setPlayingAudioId(asset.id);
  };

  const commitRename = async (assetId: string) => {
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    if (trimmed) {
      await invoke("rename_asset", { assetId, name: trimmed });
    }
    if (drawerMode === "edge") {
      await invoke("set_shelf_focusable", { focusable: false });
    }
  };

  const edgeSide = store?.settings.edgeSide ?? "right";
  const previewBg = store?.settings.previewBg ?? "dark";
  const isOnlineMode = store?.settings.onlineMode ?? false;

  // =====================================================
  // COLLAPSED EDGE PILL VIEW
  // =====================================================
  if (!expanded) {
    return (
      <div
        className={`pill-container edge-${edgeSide}`}
        onMouseEnter={handlePillEnter}
        onMouseLeave={handlePillLeave}
        onClick={handlePillClick}
        title="1dropper — Hover atau klik untuk buka shelf"
      >
        <div className="edge-pill">
          <div className="pill-dot" />
          <div className="pill-bar" />
        </div>
      </div>
    );
  }

  // =====================================================
  // EXPANDED STEALTH DRAWER VIEW
  // =====================================================
  return (
    <div
      className="shelf-shell"
      onMouseEnter={handleDrawerEnter}
      onMouseLeave={handleDrawerLeave}
    >
      <div className={`shelf-panel mode-${drawerMode}`}>
        {/* Top Header */}
        <div className="shelf-header">
          <div className="brand-group">
            <div className="brand-mark">
              <ArrowDownToLine size={13} color="#ffffff" strokeWidth={2.6} />
            </div>
            <div className="brand-title">
              <span>1</span>dropper
            </div>
            {activeApp && (
              <div
                className="active-app-chip"
                title={`Active app: ${activeApp.displayName} (${activeApp.processName})`}
              >
                <span className="active-app-dot" />
                {activeApp.displayName}
              </div>
            )}
          </div>

          <div className="header-actions">
            <button
              className={`icon-btn ${previewBg === "light" ? "active" : ""}`}
              onClick={handleTogglePreviewBg}
              title={`Checkerboard BG: ${previewBg === "dark" ? "Dark" : "Light"} (klik untuk ganti)`}
            >
              <Contrast size={14} />
            </button>
            <button
              className={`icon-btn ${pinnedOpen ? "active" : ""}`}
              onClick={handleTogglePinOpen}
              title={pinnedOpen ? "Unpin (Auto-hide aktif)" : "Pin drawer biar tetap kebuka"}
            >
              {pinnedOpen ? <PinOff size={14} /> : <Pin size={14} />}
            </button>
            <button
              className="icon-btn"
              onClick={() => invoke("open_settings_window", { tab: null })}
              title="Settings & Open Apps"
            >
              <Settings size={14} />
            </button>
            <button
              className="icon-btn"
              onClick={() => invoke("force_collapse_shelf")}
              title="Collapse (Esc)"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Local <-> Google Drive Toggle Bar */}
        <div className="mode-switch-bar">
          <div className="mode-pill-group">
            <button
              className={`mode-pill-btn ${!isOnlineMode ? "active-local" : ""}`}
              onClick={() => handleSetOnlineMode(false)}
              title="Buka aset lokal dari PC kamu (Offline)"
            >
              <HardDrive size={12} />
              Local
            </button>
            <button
              className={`mode-pill-btn ${isOnlineMode ? "active" : ""}`}
              onClick={() => handleSetOnlineMode(true)}
              title="Buka & sinkron aset dari Google Drive (Online)"
            >
              <Cloud size={12} />
              Google Drive
              {googleAuth?.signedIn && <span className="online-dot" />}
            </button>
          </div>
        </div>

        {isOnlineMode ? (
          !googleAuth?.signedIn ? (
            <div className="asset-scroll" style={{ paddingTop: 10 }}>
              <div className="drive-banner-card">
                <div className="empty-icon-ring">
                  <Cloud size={22} />
                </div>
                <div className="empty-title">Login Gmail untuk Google Drive</div>
                <div className="empty-desc">
                  Hubungkan akun Gmail kamu untuk sync & sharing aset tim lewat Google Drive. Saat
                  tidak dipakai, cukup switch balik ke tab <strong>Local</strong>.
                </div>
                <button
                  className="btn-crimson"
                  onClick={handleQuickGoogleLogin}
                  disabled={signingIn}
                  style={{ marginTop: 4 }}
                >
                  {signingIn ? <Loader2 size={14} className="spin" /> : <LogIn size={14} />}
                  {signingIn
                    ? "Menunggu login di browser..."
                    : googleAuth?.hasOauthConfig
                    ? "Sign in with Google"
                    : "Setup & Login Gmail"}
                </button>
                <button
                  className="btn-secondary"
                  style={{ height: 27, fontSize: 11 }}
                  onClick={() => handleSetOnlineMode(false)}
                >
                  Kembali ke Local
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Drive Scope Switcher + Folder Actions */}
              <div className="drive-scope-row">
                <div className="drive-scope-tabs">
                  <button
                    className={`scope-chip ${driveScope === "mine" ? "active" : ""}`}
                    onClick={() => setDriveScope("mine")}
                    title={
                      store?.settings.driveWorkspaceFolderId
                        ? `Team Workspace: ${driveRoot?.name ?? "1dropper"}`
                        : "Folder di dalam My Drive / 1dropper"
                    }
                  >
                    <Cloud size={11} />
                    {store?.settings.driveWorkspaceFolderId
                      ? driveRoot?.name ?? "Workspace"
                      : "My 1dropper"}
                  </button>
                  <button
                    className={`scope-chip ${driveScope === "shared" ? "active" : ""}`}
                    onClick={() => setDriveScope("shared")}
                    title="Folder Google Drive yang di-share orang lain ke kamu"
                  >
                    <Users size={11} />
                    Shared
                  </button>
                </div>

                <div className="header-actions">
                  <button
                    className={`icon-btn ${showNewFolderInput ? "active" : ""}`}
                    onClick={async () => {
                      const next = !showNewFolderInput;
                      setShowNewFolderInput(next);
                      if (next) {
                        await invoke("set_shelf_focusable", { focusable: true });
                      } else if (drawerMode === "edge") {
                        await invoke("set_shelf_focusable", { focusable: false });
                      }
                    }}
                    title="Buat folder baru di Google Drive"
                  >
                    <FolderPlus size={14} />
                  </button>
                  {(selectedDriveFolder?.webViewLink || driveRoot?.webViewLink) && (
                    <button
                      className="icon-btn"
                      onClick={() => {
                        const link =
                          selectedDriveFolder?.webViewLink || driveRoot?.webViewLink;
                        if (link) invoke("open_external_url", { url: link });
                      }}
                      title="Buka / Share folder ini di Google Drive"
                    >
                      <Share2 size={13} />
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    onClick={() => {
                      loadDriveFolders(driveScope, selectedDriveFolderId);
                      if (selectedDriveFolder) loadDriveFiles(selectedDriveFolder);
                    }}
                    title="Refresh Google Drive"
                  >
                    <RefreshCw
                      size={13}
                      className={driveLoadingFolders || driveLoadingFiles ? "spin" : ""}
                    />
                  </button>
                </div>
              </div>

              {/* Inline Create Drive Folder Input */}
              {showNewFolderInput && (
                <form className="new-folder-bar" onSubmit={handleCreateDriveFolder}>
                  <input
                    type="text"
                    className="search-input"
                    style={{ padding: "0 10px", height: 28 }}
                    placeholder="Nama folder baru di Drive..."
                    value={newFolderName}
                    autoFocus
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onFocus={() => invoke("set_shelf_focusable", { focusable: true })}
                  />
                  <button
                    type="submit"
                    className="btn-add-primary"
                    style={{ height: 28 }}
                    disabled={creatingFolder}
                  >
                    {creatingFolder ? <Loader2 size={12} className="spin" /> : "Buat"}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setShowNewFolderInput(false);
                      if (drawerMode === "edge") {
                        invoke("set_shelf_focusable", { focusable: false });
                      }
                    }}
                  >
                    <X size={13} />
                  </button>
                </form>
              )}

              {/* Search + Upload to Drive */}
              <div className="shelf-toolbar">
                <div className="search-box">
                  <Search size={13} className="search-icon" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    className="search-input"
                    placeholder="Cari aset di folder Drive..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onFocus={() => invoke("set_shelf_focusable", { focusable: true })}
                    onBlur={() => {
                      if (drawerMode === "edge") {
                        invoke("set_shelf_focusable", { focusable: false });
                      }
                    }}
                  />
                  {search && (
                    <button className="search-clear" onClick={() => setSearch("")}>
                      <X size={12} />
                    </button>
                  )}
                </div>
                <button
                  className="btn-add-primary"
                  onClick={handleUploadDriveClick}
                  disabled={driveUploading || !selectedDriveFolder}
                  title="Upload file ke folder Drive yang aktif"
                >
                  {driveUploading ? (
                    <Loader2 size={13} className="spin" />
                  ) : (
                    <Upload size={13} strokeWidth={2.4} />
                  )}
                  Upload
                </button>
              </div>

              {/* Drive Folder Pills */}
              <div className="collection-bar">
                {driveLoadingFolders && driveFolders.length === 0 ? (
                  <span style={{ fontSize: 11, color: "#646473", padding: "3px 4px" }}>
                    Memuat folder Drive...
                  </span>
                ) : driveFolders.length === 0 ? (
                  <span style={{ fontSize: 11, color: "#646473", padding: "3px 4px" }}>
                    {driveScope === "shared"
                      ? "Belum ada folder yang di-share ke Gmail kamu"
                      : "Belum ada folder — klik ikon + Folder di atas"}
                  </span>
                ) : (
                  driveFolders.map((folder) => (
                    <button
                      key={folder.id}
                      className={`col-pill ${selectedDriveFolderId === folder.id ? "active" : ""}`}
                      onClick={() => setSelectedDriveFolderId(folder.id)}
                      title={
                        folder.ownerName
                          ? `${folder.name} (by ${folder.ownerName})`
                          : folder.name
                      }
                    >
                      <span
                        className="col-dot"
                        style={{ background: folder.shared ? "#22c55e" : "#ef233c" }}
                      />
                      {folder.name}
                    </button>
                  ))
                )}
              </div>

              {/* Drive Asset Grid */}
              <div className="asset-scroll">
                {driveError ? (
                  <div className="empty-zone">
                    <div className="empty-title">Gagal memuat Google Drive</div>
                    <div className="empty-desc">{driveError}</div>
                    <button
                      className="btn-add-primary"
                      onClick={() => loadDriveFolders(driveScope, selectedDriveFolderId)}
                    >
                      <RefreshCw size={13} /> Coba Lagi
                    </button>
                  </div>
                ) : driveLoadingFiles ? (
                  <div className="empty-zone">
                    <Loader2 size={24} color="#ef233c" className="spin" />
                    <div className="empty-desc">
                      Mengambil daftar aset dari{" "}
                      <strong>{selectedDriveFolder?.name ?? "Drive"}</strong>...
                    </div>
                  </div>
                ) : filteredDriveFiles.length === 0 ? (
                  <div className="empty-zone">
                    <div className="empty-icon-ring">
                      <Cloud size={20} />
                    </div>
                    <div className="empty-title">
                      {!selectedDriveFolder
                        ? driveScope === "shared"
                          ? "Belum ada Shared Folder"
                          : "Buat folder dulu"
                        : search
                        ? "Aset Drive tidak ditemukan"
                        : `Folder "${selectedDriveFolder.name}" kosong`}
                    </div>
                    <div className="empty-desc">
                      {selectedDriveFolder
                        ? "Drag & drop file lokal ke sini atau klik Upload agar bisa di-share & dipakai bareng tim!"
                        : driveScope === "shared"
                        ? "Minta teman share folder aset mereka di Google Drive ke Gmail kamu, lalu klik Refresh."
                        : "Klik ikon + Folder untuk membuat koleksi baru di Google Drive."}
                    </div>
                    {selectedDriveFolder && !search && (
                      <button className="btn-add-primary" onClick={handleUploadDriveClick}>
                        <Upload size={13} /> Upload ke Drive
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="asset-grid">
                    {filteredDriveFiles.map((asset) => {
                      const localSrc = asset.localPath ? convertFileSrc(asset.localPath) : null;
                      const showRemoteThumb =
                        !localSrc && asset.thumbnailLink && !brokenThumbs[asset.id];
                      return (
                        <div
                          key={asset.id}
                          className={`asset-card ${asset.isDownloaded ? "pinned" : ""}`}
                          onPointerDown={(e) => handleDriveAssetPointerDown(e, asset)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setDriveContextMenu({
                              asset,
                              x: Math.min(e.clientX, window.innerWidth - 185),
                              y: Math.min(e.clientY, window.innerHeight - 170),
                            });
                          }}
                          title={`${asset.name} (${formatBytes(asset.sizeBytes)})\n${
                            asset.isDownloaded
                              ? "Sudah di-download — langsung tarik ke editor!"
                              : "Tarik keluar untuk auto-download ke downloads/" +
                                asset.folderName
                          }`}
                        >
                          <div className={`asset-thumb bg-${previewBg}`}>
                            {localSrc && asset.kind === "image" && (
                              <img
                                src={localSrc}
                                alt={asset.displayName}
                                draggable={false}
                                loading="lazy"
                              />
                            )}
                            {localSrc && asset.kind === "video" && (
                              <video
                                src={localSrc}
                                muted
                                loop
                                playsInline
                                preload="metadata"
                                onMouseEnter={(e) => {
                                  e.currentTarget.play().catch(() => {});
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.pause();
                                  e.currentTarget.currentTime = 0;
                                }}
                              />
                            )}
                            {showRemoteThumb && (
                              <img
                                src={asset.thumbnailLink!}
                                alt={asset.displayName}
                                draggable={false}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                onError={() =>
                                  setBrokenThumbs((prev) => ({ ...prev, [asset.id]: true }))
                                }
                              />
                            )}
                            {!showRemoteThumb &&
                              !(localSrc && (asset.kind === "image" || asset.kind === "video")) && (
                                <div className="asset-fallback-preview">
                                  {asset.kind === "video" ? (
                                    <Film size={24} color="#ef233c" />
                                  ) : asset.kind === "audio" ? (
                                    <Music size={24} color="#ef233c" />
                                  ) : (
                                    <FileIcon size={24} color="#ef233c" />
                                  )}
                                  <span
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 700,
                                      textTransform: "uppercase",
                                    }}
                                  >
                                    .{asset.ext || "file"}
                                  </span>
                                </div>
                              )}

                            <span className="ext-badge">{asset.ext || "file"}</span>

                            {asset.isDownloaded ? (
                              <span className="cache-badge ready" title="Tersimpan lokal (0ms drag)">
                                <CheckCircle2 size={9} />
                                Ready
                              </span>
                            ) : (
                              <button
                                className="cache-badge cloud"
                                style={{ cursor: "pointer" }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDownloadDriveOnly(asset);
                                }}
                                title="Klik untuk download ke downloads/"
                              >
                                <CloudDownload size={9} />
                                Drive
                              </button>
                            )}

                            <div className="drag-hint-pill">
                              {asset.isDownloaded ? "Drag to app" : "Download & Drag"}
                            </div>
                          </div>

                          <div className="asset-meta">
                            <span className="asset-name">{asset.displayName}</span>
                            <button
                              className="icon-btn"
                              style={{ width: 20, height: 20 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setDriveContextMenu({
                                  asset,
                                  x: Math.min(rect.left - 140, window.innerWidth - 185),
                                  y: Math.min(rect.bottom + 4, window.innerHeight - 170),
                                });
                              }}
                              title="Opsi aset Drive"
                            >
                              <MoreHorizontal size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )
        ) : (
          <>
            {/* Search + Add */}
        <div className="shelf-toolbar">
          <div className="search-box">
            <Search size={13} className="search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="search-input"
              placeholder="Cari aset (footer, logo, sfx)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onFocus={() => invoke("set_shelf_focusable", { focusable: true })}
              onBlur={() => {
                if (drawerMode === "edge") {
                  invoke("set_shelf_focusable", { focusable: false });
                }
              }}
            />
            {search && (
              <button className="search-clear" onClick={() => setSearch("")}>
                <X size={12} />
              </button>
            )}
          </div>
          <button className="btn-add-primary" onClick={handleAddFilesClick} title="Tambah file aset">
            <Plus size={14} strokeWidth={2.5} />
            Add
          </button>
        </div>

        {/* Collections Bar */}
        <div className="collection-bar">
          <button
            className={`col-pill ${selectedCol === "all" ? "active" : ""}`}
            onClick={() => setSelectedCol("all")}
          >
            All <span className="col-count">{store?.assets.length ?? 0}</span>
          </button>
          {store?.collections.map((col) => {
            const count = store.assets.filter((a) => a.collectionId === col.id).length;
            return (
              <button
                key={col.id}
                className={`col-pill ${selectedCol === col.id ? "active" : ""}`}
                onClick={() => setSelectedCol(col.id)}
              >
                <span className="col-dot" style={{ background: col.color }} />
                {col.name}
                <span className="col-count">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Asset Grid */}
        <div className="asset-scroll">
          {filteredAssets.length === 0 ? (
            <div className="empty-zone">
              <div className="empty-icon-ring">
                <Upload size={20} />
              </div>
              <div className="empty-title">
                {search ? "Aset tidak ditemukan" : "Shelf masih kosong"}
              </div>
              <div className="empty-desc">
                {search
                  ? "Coba kata kunci lain atau pindah tab collection."
                  : "Drag & drop file PNG, video, atau SFX langsung ke sini — lalu tinggal tarik keluar ke video/photo editor!"}
              </div>
              {!search && (
                <button className="btn-add-primary" onClick={handleAddFilesClick}>
                  <Plus size={14} /> Pilih Aset
                </button>
              )}
            </div>
          ) : (
            <div className="asset-grid">
              {filteredAssets.map((asset) => {
                const src = convertFileSrc(asset.filePath);
                return (
                  <div
                    key={asset.id}
                    className={`asset-card ${asset.pinned ? "pinned" : ""}`}
                    onPointerDown={(e) => handleAssetPointerDown(e, asset)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({
                        asset,
                        x: Math.min(e.clientX, window.innerWidth - 180),
                        y: Math.min(e.clientY, window.innerHeight - 210),
                      });
                    }}
                    title={`${asset.name}.${asset.ext}\nTarik (drag) langsung ke Premiere, CapCut, Photoshop, dll.`}
                  >
                    <div className={`asset-thumb bg-${previewBg}`}>
                      {asset.kind === "image" && (
                        <img src={src} alt={asset.name} draggable={false} loading="lazy" />
                      )}

                      {asset.kind === "video" && (
                        <video
                          src={src}
                          muted
                          loop
                          playsInline
                          preload="metadata"
                          onMouseEnter={(e) => {
                            e.currentTarget.play().catch(() => {});
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.pause();
                            e.currentTarget.currentTime = 0;
                          }}
                        />
                      )}

                      {asset.kind === "audio" && (
                        <div className="asset-fallback-preview">
                          <button
                            className="audio-play-btn"
                            onClick={(e) => handleToggleAudio(e, asset)}
                            title={playingAudioId === asset.id ? "Stop preview" : "Play preview"}
                          >
                            {playingAudioId === asset.id ? (
                              <Square size={13} fill="currentColor" />
                            ) : (
                              <Play size={14} fill="currentColor" />
                            )}
                          </button>
                        </div>
                      )}

                      {asset.kind === "other" && (
                        <div className="asset-fallback-preview">
                          <FileIcon size={24} color="#ef233c" />
                          <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase" }}>
                            .{asset.ext || "file"}
                          </span>
                        </div>
                      )}

                      <span className="ext-badge">
                        {asset.kind === "video" && (
                          <Film size={9} style={{ marginRight: 3, verticalAlign: "-1px" }} />
                        )}
                        {asset.kind === "audio" && (
                          <Music size={9} style={{ marginRight: 3, verticalAlign: "-1px" }} />
                        )}
                        {asset.ext || "file"}
                      </span>

                      <div className="card-overlay-actions">
                        <button
                          className={`card-mini-btn ${asset.pinned ? "pinned-active" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            invoke("toggle_pin_asset", { assetId: asset.id });
                          }}
                          title={asset.pinned ? "Unpin aset" : "Pin ke paling atas"}
                        >
                          <Pin size={11} />
                        </button>
                        <button
                          className="card-mini-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setContextMenu({
                              asset,
                              x: Math.min(rect.left - 130, window.innerWidth - 180),
                              y: Math.min(rect.bottom + 4, window.innerHeight - 210),
                            });
                          }}
                          title="Opsi aset"
                        >
                          <MoreHorizontal size={12} />
                        </button>
                      </div>

                      <div className="drag-hint-pill">Drag to app</div>
                    </div>

                    <div className="asset-meta">
                      {renamingId === asset.id ? (
                        <input
                          type="text"
                          className="input-dark"
                          style={{ height: 22, width: "100%", fontSize: 11, padding: "0 6px" }}
                          value={renameDraft}
                          autoFocus
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(asset.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitRename(asset.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                        />
                      ) : (
                        <span className="asset-name">{asset.name}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
          </>
        )}

        {/* Realtime Download Progress Popup (for Drive Asset Downloads) */}
        {downloadPopup && (
          <div className="download-popup-backdrop">
            <div className="download-popup-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                  {downloadPopup.status === "done" ? (
                    <CheckCircle2 size={16} color="#22c55e" />
                  ) : (
                    <Download size={15} color="#ef233c" />
                  )}
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {downloadPopup.status === "done"
                      ? "Download Selesai!"
                      : downloadPopup.status === "error"
                      ? "Download Gagal"
                      : "Downloading dari Drive..."}
                  </span>
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: "#ef233c" }}>
                  {Math.round(downloadPopup.percent)}%
                </span>
              </div>

              <div style={{ fontSize: 11.5, color: "#f5f5f7", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {downloadPopup.fileName}
              </div>
              <div style={{ fontSize: 10.5, color: "#a1a1b0" }}>
                Folder: <span style={{ color: "#fda4af" }}>downloads/{downloadPopup.collectionName}</span>
              </div>

              <div className="download-progress-track">
                <div
                  className="download-progress-fill"
                  style={{ width: `${Math.min(100, Math.max(2, downloadPopup.percent))}%` }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "#646473" }}>
                <span>
                  {formatBytes(downloadPopup.downloadedBytes)}
                  {downloadPopup.totalBytes > 0 ? ` / ${formatBytes(downloadPopup.totalBytes)}` : ""}
                </span>
                {downloadPopup.status === "error" && (
                  <button
                    className="btn-secondary"
                    style={{ height: 22, padding: "0 8px", fontSize: 10.5 }}
                    onClick={() => setDownloadPopup(null)}
                  >
                    Tutup
                  </button>
                )}
              </div>
              {downloadPopup.error && (
                <div style={{ fontSize: 11, color: "#fb7185" }}>{downloadPopup.error}</div>
              )}
            </div>
          </div>
        )}

        {/* External OS Drop Overlay */}
        {externalDragOver && (
          <div className="drop-overlay">
            <div className="empty-icon-ring">
              {isOnlineMode && googleAuth?.signedIn ? (
                <Upload size={22} />
              ) : (
                <ArrowDownToLine size={22} />
              )}
            </div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>
              {isOnlineMode && googleAuth?.signedIn
                ? "Drop untuk upload ke Google Drive"
                : "Drop untuk simpan ke 1dropper"}
            </div>
            <div style={{ fontSize: 11.5, color: "#fca5b2" }}>
              {isOnlineMode && googleAuth?.signedIn
                ? `Folder Drive: ${selectedDriveFolder?.name ?? "(pilih folder)"}`
                : `Masuk ke collection: ${activeCollectionName}`}
            </div>
          </div>
        )}

        {/* Footer Hint */}
        <div className="shelf-footer">
          {toast ? (
            <span className="toast-inline">{toast}</span>
          ) : (
            <span>
              Tarik kartu langsung ke editor ·{" "}
              <span className="kbd">{store?.settings.hotkey ?? "Alt+Space"}</span>
            </span>
          )}
          <span style={{ textTransform: "uppercase", fontSize: 9.5, letterSpacing: "0.06em" }}>
            {isOnlineMode
              ? "Drive"
              : store?.settings.storageMode === "vault"
              ? "Vault"
              : "Link"}
          </span>
        </div>

        {/* Context Menu */}
        {contextMenu && store && (
          <div
            className="context-menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              className="context-item"
              onClick={() => {
                invoke("toggle_pin_asset", { assetId: contextMenu.asset.id });
                setContextMenu(null);
              }}
            >
              <Pin size={13} />
              {contextMenu.asset.pinned ? "Unpin Aset" : "Pin ke Atas"}
            </button>
            <button
              className="context-item"
              onClick={async () => {
                setRenamingId(contextMenu.asset.id);
                setRenameDraft(contextMenu.asset.name);
                setContextMenu(null);
                await invoke("set_shelf_focusable", { focusable: true });
              }}
            >
              <Search size={13} />
              Rename
            </button>
            <button
              className="context-item"
              onClick={() => {
                invoke("reveal_in_explorer", { path: contextMenu.asset.filePath });
                setContextMenu(null);
              }}
            >
              <FolderOpen size={13} />
              Reveal in Explorer
            </button>

            <div className="context-sep" />
            <div className="context-label">Move to collection</div>
            {store.collections.map((c) => (
              <button
                key={c.id}
                className="context-item"
                style={{
                  opacity: contextMenu.asset.collectionId === c.id ? 0.5 : 1,
                }}
                onClick={() => {
                  invoke("move_asset_collection", {
                    assetId: contextMenu.asset.id,
                    collectionId: c.id,
                  });
                  setContextMenu(null);
                }}
              >
                <span className="col-dot" style={{ background: c.color }} />
                {c.name}
              </button>
            ))}

            <div className="context-sep" />
            <button
              className="context-item danger"
              onClick={() => {
                invoke("remove_asset", { assetId: contextMenu.asset.id });
                setContextMenu(null);
                showToast("Aset dihapus");
              }}
            >
              <Trash2 size={13} />
              Hapus Aset
            </button>
          </div>
        )}

        {/* Drive Asset Context Menu */}
        {driveContextMenu && (
          <div
            className="context-menu"
            style={{ left: driveContextMenu.x, top: driveContextMenu.y }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              className="context-item"
              onClick={() => {
                const a = driveContextMenu.asset;
                setDriveContextMenu(null);
                handleDownloadDriveOnly(a);
              }}
            >
              <Download size={13} />
              {driveContextMenu.asset.isDownloaded ? "Re-download dari Drive" : "Download Sekarang"}
            </button>
            {driveContextMenu.asset.localPath && (
              <button
                className="context-item"
                onClick={() => {
                  invoke("reveal_in_explorer", { path: driveContextMenu.asset.localPath });
                  setDriveContextMenu(null);
                }}
              >
                <FolderOpen size={13} />
                Reveal in Downloads
              </button>
            )}
            {driveContextMenu.asset.webViewLink && (
              <button
                className="context-item"
                onClick={() => {
                  invoke("open_external_url", { url: driveContextMenu.asset.webViewLink });
                  setDriveContextMenu(null);
                }}
              >
                <ExternalLink size={13} />
                Buka di Google Drive
              </button>
            )}
            <div className="context-sep" />
            <button
              className="context-item danger"
              onClick={async () => {
                const a = driveContextMenu.asset;
                setDriveContextMenu(null);
                try {
                  await invoke("drive_trash_file", { fileId: a.id });
                  setDriveFiles((prev) => prev.filter((f) => f.id !== a.id));
                  showToast(`"${a.displayName}" dipindah ke Trash Drive`);
                } catch (err) {
                  showToast(String(err));
                }
              }}
            >
              <Trash2 size={13} />
              Hapus dari Drive
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
