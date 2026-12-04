use serde::{Deserialize, Serialize};
use specta::Type;

/// Whether this copy of the app can update itself (the frontend shows the
/// update UI only for `Supported`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdateSupport {
    /// The Windows installer (NSIS) or a Linux AppImage.
    Supported,
    /// A `bun tauri dev` build: there is nothing installed to replace.
    DevBuild,
    /// Installed from a `.deb` or `.rpm`: the system's package manager
    /// updates it, and replacing its files would fight that.
    PackageManager,
    /// Portable copy (`portable` marker beside the executable): updated by
    /// replacing the executable / zip rather than running an installer.
    Portable,
    /// A platform without updates (mobile, for now).
    Unsupported,
}

/// See [`UpdateSupport`]. The updater plugin itself is registered on every
/// desktop build; this only decides whether the frontend uses it.
#[tauri::command]
#[specta::specta]
pub fn update_support() -> UpdateSupport {
    if cfg!(debug_assertions) {
        return UpdateSupport::DevBuild;
    }
    if crate::util::paths::is_portable() {
        return UpdateSupport::Portable;
    }
    if cfg!(target_os = "windows") {
        // NSIS is the only non-portable Windows bundle.
        return UpdateSupport::Supported;
    }
    if cfg!(target_os = "linux") {
        // The AppImage runtime sets APPIMAGE to the file being run.
        return if std::env::var_os("APPIMAGE").is_some() {
            UpdateSupport::Supported
        } else {
            UpdateSupport::PackageManager
        };
    }
    UpdateSupport::Unsupported
}
