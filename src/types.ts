export interface AssetItem {
  id: string;
  name: string;
  filePath: string;
  originalPath: string;
  collectionId: string;
  kind: "image" | "video" | "audio" | "other";
  ext: string;
  sizeBytes: number;
  pinned: boolean;
  addedAt: number;
}

export interface Collection {
  id: string;
  name: string;
  color: string;
  icon: string;
}

export interface AppRule {
  processName: string;
  displayName: string;
  collectionId: string | null;
  autoSwitch: boolean;
  hideEdgePill: boolean;
}

export interface AppSettings {
  edgeDockEnabled: boolean;
  edgeSide: "right" | "left";
  edgeYPercent: number;
  hoverDelayMs: number;
  hotkeyEnabled: boolean;
  hotkey: string;
  hotkeySummonMode: "cursor" | "edge";
  autoCloseAfterDrag: boolean;
  autoSwitchByApp: boolean;
  storageMode: "vault" | "link";
  vaultDir: string;
  previewBg: "dark" | "light";
  onlineMode: boolean;
  downloadsDir: string;
  driveWorkspaceFolderId: string;
}

export interface GoogleUserProfile {
  email: string;
  name: string;
  picture: string;
}

export interface GoogleAuthStatus {
  signedIn: boolean;
  user: GoogleUserProfile | null;
  hasOauthConfig: boolean;
  clientId: string;
  hasClientSecret: boolean;
}

export interface DownloadProgressPayload {
  id: string;
  fileName: string;
  collectionName: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  status: "downloading" | "done" | "error";
  localPath: string | null;
  error: string | null;
}

export interface DriveFolder {
  id: string;
  name: string;
  webViewLink: string | null;
  shared: boolean;
  ownerName: string | null;
}

export interface DriveFoldersPayload {
  root: DriveFolder | null;
  folders: DriveFolder[];
}

export interface DriveAssetItem {
  id: string;
  name: string;
  displayName: string;
  mimeType: string;
  kind: "image" | "video" | "audio" | "other";
  ext: string;
  sizeBytes: number;
  thumbnailLink: string | null;
  webViewLink: string | null;
  folderId: string;
  folderName: string;
  isDownloaded: boolean;
  localPath: string | null;
}

export interface DriveDragResult {
  status: "dropped" | "cancelled" | "downloaded_ready" | "busy";
  localPath: string;
}

export interface AppStoreData {
  settings: AppSettings;
  collections: Collection[];
  assets: AssetItem[];
  appRules: AppRule[];
}

export interface OpenAppInfo {
  processName: string;
  displayName: string;
  windowTitle: string;
  exePath: string;
  isActive: boolean;
}

export interface ActiveAppPayload {
  processName: string;
  displayName: string;
  windowTitle: string;
}

export interface DrawerStatePayload {
  expanded: boolean;
  mode: "pill" | "edge" | "hotkey";
}

export interface AutoSwitchPayload {
  collectionId: string;
  processName: string;
  displayName: string;
}
