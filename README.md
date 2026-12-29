# 1dropper

**1dropper** adalah widget floating *asset shelf* super ringan (~30 MB RAM, Tauri v2 + Rust + Win32 Native) untuk menyimpan dan men-drag & drop aset gambar, video, dan SFX langsung ke aplikasi video & photo editor (Premiere Pro, CapCut, DaVinci Resolve, After Effects, Photoshop, Figma, Canva, dll.).

## Fitur Utama

- **Zero-Clutter Stealth UI (Hitam & Merah):**
  - **Edge-Dock Pill:** Tab tipis auto-hide di pinggir kanan/kiri layar — tidak mencuri fokus window editor (`WS_EX_NOACTIVATE`).
  - **Global Hotkey (`Alt + Space`):** Pop-up cepat dekat kursor, otomatis menutup diri setelah aset di-drag atau tekan `Esc`.
- **Native Windows Drag & Drop (`CF_HDROP` / `DROPEFFECT_COPY`):**
  - Mode selalu `COPY` sehingga file aset asli tidak pernah ikut terhapus/berpindah.
  - Drawer otomatis menghilang sesaat selama drag agar timeline/canvas 100% bersih.
  - Preview checkerboard adaptif (Dark/Light) untuk PNG transparan, hover preview untuk video, dan audio preview untuk SFX.
- **Context-Aware Open Apps Rules:**
  - Panel Settings otomatis membaca window aplikasi yang sedang terbuka (`EnumWindows`) untuk auto-switch collection per aplikasi atau menyembunyikan edge pill di aplikasi tertentu.
- **Mode Local ↔ Google Drive (Team Workspace Sync):**
  - Toggle cepat antara aset **Local** (offline, Vault anti *Media Offline*) dan **Google Drive** (online, login Gmail OAuth 2.0 PKCE).
  - Mendukung **Default Team Workspace Folder**, buat folder & upload langsung dari 1dropper, serta buka folder `Shared with me`.
  - Drag aset dari Google Drive otomatis men-download secara realtime dengan popup progress ke `downloads/<Nama Folder>/<nama_file>` dan langsung menyambung ke native drag & drop.

## Cara Pakai Versi Tim

1. Download **`1dropper.exe`** dari halaman **Releases** repo ini.
2. Jalankan `1dropper.exe` (tidak perlu install).
3. Hover tepi kanan layar atau tekan **`Alt + Space`**.
4. Switch toggle ke **Google Drive** → klik **Sign in with Google** (login pakai akun Gmail masing-masing yang sudah diberi akses ke folder tim).
5. Langsung tarik aset ke Premiere / CapCut / Photoshop!

## Development & Build Sendiri

Prasyarat: Node.js, Rust (`cargo`), dan Visual Studio C++ Build Tools.

```powershell
npm install
npm run tauri -- build --no-bundle
```

### Build Versi Tim (Zero-Config Defaults)

Untuk menanamkan default OAuth Desktop Client ID & Team Workspace Folder ID saat compile tanpa menyimpannya di source code:

```powershell
$env:ONEDROPPER_DEFAULT_CLIENT_ID = "your-client-id.apps.googleusercontent.com"
$env:ONEDROPPER_DEFAULT_CLIENT_SECRET = "your-client-secret"
$env:ONEDROPPER_DEFAULT_WORKSPACE_ID = "your-drive-folder-id"
npm run tauri -- build --no-bundle
```
