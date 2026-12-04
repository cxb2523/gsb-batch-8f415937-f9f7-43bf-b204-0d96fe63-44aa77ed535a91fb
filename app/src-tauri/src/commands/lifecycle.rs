use std::path::PathBuf;
use tauri::{Emitter, Manager};

use crate::{commands, windows};

/// Closes the calling window; exits the app if it was the last editor window.
#[tauri::command]
#[specta::specta]
pub fn quit(app: tauri::AppHandle, window: tauri::WebviewWindow) {
    let editor_windows = app
        .webview_windows()
        .keys()
        .filter(|l| l.as_str() != commands::AUDIENCE)
        .count();
    if editor_windows > 1 {
        let _ = window.destroy();
    } else {
        app.exit(0);
    }
}

#[tauri::command]
#[specta::specta]
pub fn ready(app: tauri::AppHandle, window: tauri::WebviewWindow) {
    let label = window.label().to_string();
    let _ = window.show();
    let _ = window.set_focus();
    app.state::<windows::WindowRegistry>().set_focused(&label);

    if label == "main" {
        #[cfg(desktop)]
        {
            use std::sync::atomic::{AtomicBool, Ordering};
            use crate::{structs::ResultExt, util::handle_args};

            static HANDLED_INITIAL_ARGS: AtomicBool = AtomicBool::new(false);
            if !HANDLED_INITIAL_ARGS.swap(true, Ordering::SeqCst) {
                handle_args(&app, None, None).unwrap_or_display(());
            }
        }
    } else {
        let registry = app.state::<windows::WindowRegistry>();
        let pending = registry.take_pending(&label);
        if !pending.is_empty() {
            commands::open_and_emit_to(&app, &label, &pending);
        }
        if let Some((note_id, owner)) = registry.take_pending_linked(&label) {
            let _ = app.emit_to(
                &owner,
                windows::LINK_LIFECYCLE_EVENT,
                windows::LinkLifecyclePayload::MirrorReady {
                    note_id,
                    mirror: label,
                },
            );
        }
    }
}

/// Opens a new editor window, optionally opening `path` inside it. If `path` is
/// already open in another window, focuses that window instead. The calling
/// window never counts as that: when it moves a tab out, its unregistering
/// of the file may not have arrived yet.
///
/// Must stay `async`: a sync command runs on the main thread, and building a
/// webview window there deadlocks on Windows (WebView2 needs the event loop
/// that the command is blocking), which also leaves the app unable to close.
#[tauri::command]
#[specta::specta]
pub async fn open_in_new_window(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    path: Option<String>,
) -> bool {
    if let Some(ref p) = path
        && !p.is_empty()
        && windows::focus_owner(&app, p, Some(window.label()))
    {
        return true;
    }
    let open_path = path.filter(|p| !p.is_empty()).map(PathBuf::from);
    windows::spawn_editor_window(&app, open_path).is_ok()
}

/// Opens a linked second window for `note_id`, synced live with the calling
/// window (which acts as owner until it closes and promotes a mirror).
///
/// Must stay `async` for the same WebView2 main-thread deadlock reason as
/// [`open_in_new_window`].
#[tauri::command]
#[specta::specta]
pub async fn open_linked_window(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    note_id: String,
    path: Option<String>,
) -> Option<String> {
    windows::spawn_linked_window(&app, &note_id, window.label(), path).ok()
}

/// Leaves a linked-note group when closing a tab. If this window was the owner
/// and another window still views `note_id`, promotes that window to owner.
/// Returns `true` if another window still holds `note_id` open (caller must
/// keep the shared `AssetStore` session alive).
#[tauri::command]
#[specta::specta]
pub fn leave_linked_note(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    note_id: String,
) -> bool {
    app.state::<windows::WindowRegistry>()
        .leave_linked(&app, window.label(), &note_id)
}

/// Registers that the calling window now holds `path` open.
#[tauri::command]
#[specta::specta]
pub fn register_open_file(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    path: String,
    note_id: Option<String>,
) {
    let reg = app.state::<windows::WindowRegistry>();
    reg.register_file(window.label(), &path);
    if let Some(id) = note_id {
        reg.update_linked_path(&id, &path);
    }
}

/// Unregisters `path` from the calling window when its tab closes.
#[tauri::command]
#[specta::specta]
pub fn unregister_open_file(app: tauri::AppHandle, window: tauri::WebviewWindow, path: String) {
    app.state::<windows::WindowRegistry>()
        .unregister_file(window.label(), &path);
}

/// If `path` is open in another window, focuses that window and returns `true`.
#[tauri::command]
#[specta::specta]
pub fn focus_file_window(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    path: String,
) -> bool {
    windows::focus_owner(&app, &path, Some(window.label()))
}
