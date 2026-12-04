//! Storage and cache locations, with optional USB-portable mode.
//!
//! Portable mode turns on when a `portable` file (or folder) sits next to the
//! executable — or next to the `.AppImage` file when running as a Linux
//! AppImage (`APPIMAGE`). All app data (`data.json`, `notebooks/`, `versions/`,
//! `cache/`, and the webview profile `webview/`) then live inside a `data/`
//! folder in that same directory instead of the OS profile folders.

use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_store::{Store, StoreExt};

const PORTABLE_MARKER: &str = "portable";
const PORTABLE_DATA_DIR: &str = "data";
const STORE_FILE: &str = "data.json";

static PORTABLE_DIR: OnceLock<Option<PathBuf>> = OnceLock::new();

/// Pure detection helper: if `portable` exists beside `exe_path`, returns the
/// sibling `data/` directory.
pub(crate) fn portable_dir_from(exe_path: &Path) -> Option<PathBuf> {
    let base = exe_path.parent()?;
    base.join(PORTABLE_MARKER)
        .exists()
        .then(|| base.join(PORTABLE_DATA_DIR))
}

/// The portable `data/` directory if portable mode is active, else `None`.
pub fn portable_data_dir() -> Option<&'static Path> {
    PORTABLE_DIR
        .get_or_init(|| {
            // Inside a Linux AppImage, `current_exe()` points at the read-only
            // temporary mount; `APPIMAGE` holds the actual AppImage path.
            let exe = std::env::var_os("APPIMAGE")
                .map(PathBuf::from)
                .or_else(|| std::env::current_exe().ok())?;
            portable_dir_from(&exe)
        })
        .as_deref()
}

/// Whether this process is running in portable mode.
pub fn is_portable() -> bool {
    portable_data_dir().is_some()
}

/// Root directory for persistent app data (`data.json`, `notebooks/`, `versions/`).
pub fn data_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    if let Some(dir) = portable_data_dir() {
        let _ = std::fs::create_dir_all(dir);
        return Ok(dir.to_path_buf());
    }
    app.path().app_data_dir()
}

/// Root directory for disposable caches (`assets/`, `embedded/`).
pub fn cache_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    if let Some(dir) = portable_data_dir() {
        let cache = dir.join("cache");
        let _ = std::fs::create_dir_all(&cache);
        return Ok(cache);
    }
    app.path().app_cache_dir()
}

/// Webview profile directory in portable mode (keeps WebView2 / WebKitGTK data
/// on the portable drive). `None` in normal mode so Tauri uses the OS default.
#[cfg(desktop)]
pub fn webview_data_dir() -> Option<PathBuf> {
    let dir = portable_data_dir()?.join("webview");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

/// Opens `data.json` inside the active data directory (portable or OS default).
pub fn open_store(app: &AppHandle) -> Result<Arc<Store<Wry>>, tauri_plugin_store::Error> {
    match data_dir(app) {
        Ok(dir) => app.store(dir.join(STORE_FILE)),
        Err(_) => app.store(STORE_FILE),
    }
}

#[cfg(test)]
mod tests {
    use super::portable_dir_from;

    #[test]
    fn detects_portable_marker_next_to_exe() {
        let root = std::env::temp_dir().join(format!("rn-portable-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let exe = root.join("RedNotes Plus.exe");

        assert_eq!(portable_dir_from(&exe), None);

        std::fs::write(root.join("portable"), b"").unwrap();
        assert_eq!(portable_dir_from(&exe), Some(root.join("data")));

        std::fs::remove_dir_all(root).unwrap();
    }
}
