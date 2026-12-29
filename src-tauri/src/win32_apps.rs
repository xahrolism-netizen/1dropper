use crate::models::OpenAppInfo;
use std::collections::HashMap;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::Path;

#[cfg(windows)]
use windows::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM, POINT, RECT};
#[cfg(windows)]
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
#[cfg(windows)]
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
#[cfg(windows)]
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowTextLengthW,
    GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, SetWindowLongPtrW, SetWindowPos,
    GWL_EXSTYLE, HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SWP_NOZORDER, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

#[cfg(windows)]
fn is_ignored_process(proc_lower: &str) -> bool {
    matches!(
        proc_lower,
        "1dropper.exe"
            | "onedropper.exe"
            | "textinputhost.exe"
            | "shellexperiencehost.exe"
            | "searchhost.exe"
            | "startmenuexperiencehost.exe"
            | "lockapp.exe"
            | "nvidia overlay.exe"
            | "systemsettings.exe"
    )
}

#[cfg(windows)]
fn friendly_name_from_exe(process_name: &str) -> String {
    let stem = Path::new(process_name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| process_name.to_string());
    match stem.to_lowercase().as_str() {
        "adobe premiere pro" => "Adobe Premiere Pro".to_string(),
        "afterfx" => "Adobe After Effects".to_string(),
        "photoshop" => "Adobe Photoshop".to_string(),
        "illustrator" => "Adobe Illustrator".to_string(),
        "resolve" => "DaVinci Resolve".to_string(),
        "capcut" => "CapCut".to_string(),
        "figma" => "Figma".to_string(),
        "blender" => "Blender".to_string(),
        "obs64" => "OBS Studio".to_string(),
        "chrome" => "Google Chrome".to_string(),
        "msedge" => "Microsoft Edge".to_string(),
        "brave" => "Brave Browser".to_string(),
        "firefox" => "Firefox".to_string(),
        "explorer" => "File Explorer".to_string(),
        "code" => "VS Code".to_string(),
        "canva" => "Canva".to_string(),
        _ => {
            let mut chars = stem.chars();
            match chars.next() {
                None => stem,
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        }
    }
}

#[cfg(windows)]
unsafe fn get_window_title(hwnd: HWND) -> String {
    let len = GetWindowTextLengthW(hwnd);
    if len <= 0 {
        return String::new();
    }
    let mut buf = vec![0u16; (len + 1) as usize];
    let copied = GetWindowTextW(hwnd, &mut buf);
    if copied <= 0 {
        return String::new();
    }
    OsString::from_wide(&buf[..copied as usize])
        .to_string_lossy()
        .trim()
        .to_string()
}

#[cfg(windows)]
unsafe fn get_process_path_for_hwnd(hwnd: HWND) -> Option<(String, String)> {
    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if pid == 0 {
        return None;
    }
    let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let mut buf = vec![0u16; 1024];
    let mut size = buf.len() as u32;
    let res = QueryFullProcessImageNameW(
        handle,
        PROCESS_NAME_WIN32,
        windows::core::PWSTR(buf.as_mut_ptr()),
        &mut size,
    );
    let _ = CloseHandle(handle);
    if res.is_err() || size == 0 {
        return None;
    }
    let full_path = OsString::from_wide(&buf[..size as usize])
        .to_string_lossy()
        .to_string();
    let proc_name = Path::new(&full_path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| full_path.clone());
    Some((proc_name, full_path))
}

#[cfg(windows)]
unsafe fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked: u32 = 0;
    let res = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED,
        &mut cloaked as *mut u32 as *mut _,
        std::mem::size_of::<u32>() as u32,
    );
    res.is_ok() && cloaked != 0
}

#[cfg(windows)]
pub fn get_foreground_app() -> Option<(String, String, String)> {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let (proc_name, _exe_path) = get_process_path_for_hwnd(hwnd)?;
        let proc_lower = proc_name.to_lowercase();
        if is_ignored_process(&proc_lower) {
            return None;
        }
        let title = get_window_title(hwnd);
        let display = friendly_name_from_exe(&proc_name);
        Some((proc_name, display, title))
    }
}

#[cfg(windows)]
pub fn list_open_apps(last_active_proc: Option<&str>) -> Vec<OpenAppInfo> {
    struct CollectCtx {
        entries: HashMap<String, OpenAppInfo>,
        active_lower: String,
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut CollectCtx);
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        if is_cloaked(hwnd) {
            return BOOL(1);
        }
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
            return BOOL(1);
        }
        let title = get_window_title(hwnd);
        if title.is_empty() {
            return BOOL(1);
        }
        if let Some((proc_name, exe_path)) = get_process_path_for_hwnd(hwnd) {
            let key = proc_name.to_lowercase();
            if is_ignored_process(&key) {
                return BOOL(1);
            }
            if key == "applicationframehost.exe" && title.is_empty() {
                return BOOL(1);
            }
            let display_name = if key == "applicationframehost.exe" {
                title.clone()
            } else {
                friendly_name_from_exe(&proc_name)
            };
            let is_active = !ctx.active_lower.is_empty() && key == ctx.active_lower;
            ctx.entries.entry(key).or_insert(OpenAppInfo {
                process_name: proc_name,
                display_name,
                window_title: title,
                exe_path,
                is_active,
            });
        }
        BOOL(1)
    }

    let mut ctx = CollectCtx {
        entries: HashMap::new(),
        active_lower: last_active_proc.unwrap_or("").to_lowercase(),
    };

    unsafe {
        let _ = EnumWindows(Some(enum_cb), LPARAM(&mut ctx as *mut CollectCtx as isize));
    }

    let mut list: Vec<OpenAppInfo> = ctx.entries.into_values().collect();
    list.sort_by(|a, b| {
        b.is_active
            .cmp(&a.is_active)
            .then_with(|| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase()))
    });
    list
}

#[cfg(windows)]
pub fn set_window_no_activate(hwnd_raw: isize, no_activate: bool) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut std::ffi::c_void);
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let mask = (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize;
        let new_ex = if no_activate {
            ex | mask
        } else {
            (ex & !(WS_EX_NOACTIVATE.0 as isize)) | (WS_EX_TOOLWINDOW.0 as isize)
        };
        if new_ex != ex {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_ex);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

#[cfg(windows)]
fn get_monitor_work_area_at(pt: POINT) -> RECT {
    unsafe {
        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut info).as_bool() {
            info.rcWork
        } else {
            RECT {
                left: 0,
                top: 0,
                right: 1920,
                bottom: 1040,
            }
        }
    }
}

#[cfg(windows)]
pub fn position_window_on_edge(
    hwnd_raw: isize,
    side: &str,
    y_percent: f64,
    phys_w: i32,
    phys_h: i32,
) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut std::ffi::c_void);
        let mut pt = POINT { x: 0, y: 0 };
        let _ = GetCursorPos(&mut pt);
        // Use primary monitor for docked edge so pill stays predictable
        let work = get_monitor_work_area_at(POINT { x: 10, y: 10 });
        let work_h = (work.bottom - work.top).max(200);
        let y_clamped = y_percent.clamp(0.05, 0.95);
        let mut y = work.top + ((work_h as f64) * y_clamped) as i32 - (phys_h / 2);
        y = y.clamp(work.top + 8, (work.bottom - phys_h - 8).max(work.top + 8));
        let x = if side == "left" {
            work.left
        } else {
            work.right - phys_w
        };
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            x,
            y,
            phys_w,
            phys_h,
            SWP_NOACTIVATE,
        );
    }
}

#[cfg(windows)]
pub fn is_left_mouse_down() -> bool {
    unsafe {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
        (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0
    }
}

#[cfg(not(windows))]
pub fn is_left_mouse_down() -> bool {
    false
}

#[cfg(windows)]
pub fn position_window_near_cursor(hwnd_raw: isize, phys_w: i32, phys_h: i32, activate: bool) {
    unsafe {
        let hwnd = HWND(hwnd_raw as *mut std::ffi::c_void);
        let mut pt = POINT { x: 960, y: 540 };
        let _ = GetCursorPos(&mut pt);
        let work = get_monitor_work_area_at(pt);
        let mut x = pt.x - (phys_w / 2);
        let mut y = pt.y - 44;
        x = x.clamp(work.left + 12, (work.right - phys_w - 12).max(work.left + 12));
        y = y.clamp(work.top + 12, (work.bottom - phys_h - 12).max(work.top + 12));

        let flags = if activate {
            windows::Win32::UI::WindowsAndMessaging::SET_WINDOW_POS_FLAGS(0)
        } else {
            SWP_NOACTIVATE
        };
        let _ = SetWindowPos(hwnd, HWND_TOPMOST, x, y, phys_w, phys_h, flags);
    }
}
