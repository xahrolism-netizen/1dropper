#[cfg(windows)]
use std::ffi::OsStr;
#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
#[cfg(windows)]
use std::path::Path;

#[cfg(windows)]
use windows::core::{implement, HRESULT, PCWSTR};
#[cfg(windows)]
use windows::Win32::Foundation::{
    BOOL, DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, S_OK,
};
#[cfg(windows)]
use windows::Win32::System::Com::IDataObject;
#[cfg(windows)]
use windows::Win32::System::Ole::{
    DoDragDrop, IDropSource, IDropSource_Impl, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE,
};
#[cfg(windows)]
use windows::Win32::System::SystemServices::{MODIFIERKEYS_FLAGS, MK_LBUTTON, MK_RBUTTON};
#[cfg(windows)]
use windows::Win32::UI::Shell::{
    ILClone, ILCreateFromPathW, ILFindLastID, ILFree, ILRemoveLastID, SHCreateDataObject,
};

#[cfg(windows)]
#[implement(IDropSource)]
struct CopyOnlyDropSource;

#[cfg(windows)]
impl IDropSource_Impl for CopyOnlyDropSource_Impl {
    fn QueryContinueDrag(
        &self,
        fescapepressed: BOOL,
        grfkeystate: MODIFIERKEYS_FLAGS,
    ) -> HRESULT {
        if fescapepressed.as_bool() || (grfkeystate.0 & MK_RBUTTON.0) != 0 {
            return DRAGDROP_S_CANCEL;
        }
        if (grfkeystate.0 & MK_LBUTTON.0) == 0 {
            return DRAGDROP_S_DROP;
        }
        S_OK
    }

    fn GiveFeedback(&self, _dweffect: DROPEFFECT) -> HRESULT {
        DRAGDROP_S_USEDEFAULTCURSORS
    }
}

#[cfg(windows)]
fn to_wide_null(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

/// Runs a native Windows Shell OLE DoDragDrop (CF_HDROP + Shell IDList) with strictly DROPEFFECT_COPY.
/// MUST be invoked on the UI STA thread (e.g. via Tauri `run_on_main_thread`).
#[cfg(windows)]
pub fn perform_native_file_drag(file_paths: &[String]) -> Result<String, String> {
    if file_paths.is_empty() {
        return Err("No files provided for drag".to_string());
    }

    // Validate & normalize paths
    let valid_paths: Vec<String> = file_paths
        .iter()
        .filter(|p| Path::new(p).exists())
        .cloned()
        .collect();
    if valid_paths.is_empty() {
        return Err("Asset file no longer exists on disk".to_string());
    }

    unsafe {
        // Create absolute PIDLs for each file
        let mut full_pidls = Vec::with_capacity(valid_paths.len());
        for p in &valid_paths {
            let wide = to_wide_null(p);
            let pidl = ILCreateFromPathW(PCWSTR(wide.as_ptr()));
            if pidl.is_null() {
                for old in full_pidls {
                    ILFree(Some(old));
                }
                return Err(format!("Failed to resolve Shell PIDL for: {p}"));
            }
            full_pidls.push(pidl);
        }

        // Build parent PIDL from first item + relative child PIDLs
        // (For vault files or single-file drags, all files share the same parent folder!)
        let parent_pidl = ILClone(full_pidls[0]);
        if parent_pidl.is_null() {
            for p in full_pidls {
                ILFree(Some(p));
            }
            return Err("Failed cloning parent PIDL".to_string());
        }
        let _ = ILRemoveLastID(Some(parent_pidl));

        let child_ptrs: Vec<*const windows::Win32::UI::Shell::Common::ITEMIDLIST> = full_pidls
            .iter()
            .map(|p| ILFindLastID(*p) as *const _)
            .collect();

        let data_obj_res: windows::core::Result<IDataObject> =
            SHCreateDataObject(Some(parent_pidl), Some(&child_ptrs), None);

        ILFree(Some(parent_pidl));
        for p in full_pidls {
            ILFree(Some(p));
        }

        let data_obj = data_obj_res.map_err(|e| format!("SHCreateDataObject failed: {e}"))?;
        let drop_source: IDropSource = CopyOnlyDropSource.into();
        let mut effect = DROPEFFECT_NONE;

        let hr = DoDragDrop(&data_obj, &drop_source, DROPEFFECT_COPY, &mut effect);

        if hr == DRAGDROP_S_DROP {
            Ok("dropped".to_string())
        } else if hr == DRAGDROP_S_CANCEL {
            Ok("cancelled".to_string())
        } else if hr.is_ok() {
            Ok("dropped".to_string())
        } else {
            Err(format!("DoDragDrop returned error: {:?}", hr))
        }
    }
}

#[cfg(not(windows))]
pub fn perform_native_file_drag(_file_paths: &[String]) -> Result<String, String> {
    Err("Native drag is implemented for Windows".to_string())
}
