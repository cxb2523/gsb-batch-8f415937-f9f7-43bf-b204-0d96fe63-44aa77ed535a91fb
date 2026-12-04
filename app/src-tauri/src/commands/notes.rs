use std::path::{Path, PathBuf};

use common::{
    io::archive::{Rnpf, RnpfError},
    structs::data::NoteData,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_specta::Event;

use crate::{
    assets::AssetStore,
    events::Open,
    structs::{AppError, OpenData, ResultExt},
    util::{
        app_handle,
        dialog::{DialogType, show_dialog, show_error},
        display_error, display_error_with_path,
    },
};

#[tauri::command]
#[specta::specta]
pub async fn open_notes_dialog(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Vec<OpenData> {
    let label = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let paths = app
            .dialog()
            .file()
            .add_filter("RedNotes Plus File", &["rnpf"])
            .set_picker_mode(tauri_plugin_dialog::PickerMode::Document)
            .blocking_pick_files();

        let paths = match paths {
            Some(p) => p,
            None => {
                show_dialog(DialogType::Warning, "Selection aborted".into());
                return vec![];
            }
        };

        let mut notes: Vec<PathBuf> = Vec::new();
        for f in paths {
            if let Some(p) = f.as_path() {
                let p_str = p.to_string_lossy();
                if crate::windows::focus_owner(&app, &p_str, Some(&label)) {
                    continue;
                }
                notes.push(PathBuf::from(p));
            }
        }

        open_paths(&notes)
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
#[specta::specta]
pub async fn open_notes(paths: Vec<String>) -> Vec<OpenData> {
    tauri::async_runtime::spawn_blocking(move || {
        let path_data: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
        open_paths(&path_data)
    })
    .await
    .unwrap_or_default()
}

/// Reads a note only to look at it (the jot page picker): not counted as
/// opened, so the recent list stays as it is. The caller closes its `assets`
/// session when done.
#[tauri::command]
#[specta::specta]
pub async fn peek_note(path: String) -> Option<OpenData> {
    tauri::async_runtime::spawn_blocking(move || match read_note(Path::new(&path), false) {
        Ok(data) => Some(data),
        Err(e) => {
            display_error_with_path(&path, e.into());
            None
        }
    })
    .await
    .ok()
    .flatten()
}

/// Opens files dropped on a window or passed on the command line, routing each
/// to its existing owner window (focusing it) or to the last-focused window.
pub fn open_and_emit(app: &AppHandle, paths: &[PathBuf]) {
    let target = app.state::<crate::windows::WindowRegistry>().target_window(app);
    open_and_emit_to(app, &target, paths);
}

/// Opens `paths` and emits `Open` events to `target_label`, unless a path is
/// already open in another window, which is focused instead. One already open
/// in the target itself is sent anyway: the tab manager switches to its tab.
pub fn open_and_emit_to(app: &AppHandle, target_label: &str, paths: &[PathBuf]) {
    let app = app.clone();
    let target = target_label.to_string();
    let paths = paths.to_vec();
    tauri::async_runtime::spawn_blocking(move || {
        let mut to_open = Vec::new();
        for p in paths {
            let p_str = p.to_string_lossy();
            if crate::windows::focus_owner(&app, &p_str, Some(&target)) {
                continue;
            }
            to_open.push(p);
        }
        for data in open_paths(&to_open) {
            Open(data)
                .emit_to(&app, target.as_str())
                .map_err(AppError::from)
                .unwrap_or_display(());
        }
    });
}

fn open_paths(paths: &[PathBuf]) -> Vec<OpenData> {
    paths
        .iter()
        .filter_map(|p| match open_single(p) {
            Ok(data) => Some(data),
            Err(e) => {
                display_error_with_path(&p.display().to_string(), e.into());
                None
            }
        })
        .collect()
}

/// Reads a note and opens an attachment session for it. Attachments stay in
/// the file and are served on demand; see `assets.rs`.
pub(crate) fn open_single(path: &Path) -> Result<OpenData, RnpfError> {
    read_note(path, true)
}

/// Reads a note and opens an attachment session for it; `opened` also puts
/// it at the top of the recent list.
fn read_note(path: &Path, opened: bool) -> Result<OpenData, RnpfError> {
    let archive = Rnpf::new(path)?;
    let data = archive.build_data()?;
    let path_str = path.to_str().ok_or(RnpfError::InvalidPath)?.to_string();
    let app = app_handle::get();
    let assets = app.state::<AssetStore>().open(path, &archive)?;
    if opened {
        crate::commands::touch_recent(app, &path_str);
    }

    Ok(OpenData {
        is_external: !crate::commands::is_in_library(app, path),
        path: path_str,
        note_data: data,
        assets,
    })
}

/// Stores a new attachment (an image or a rendered PDF page) for a note.
/// Sent once, when it is added; from then on it is served by URL and saved
/// from the cache. `id` is chosen by the frontend.
#[tauri::command]
#[specta::specta]
pub async fn add_asset(app: tauri::AppHandle, session: String, id: String, data_url: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        match app.state::<AssetStore>().add(&session, &id, &data_url) {
            Ok(()) => true,
            Err(e) => {
                display_error(e.into());
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}

/// Copies attachments between notes' sessions (pages pasted into another
/// note, or kept on the page clipboard). False if any could not be copied.
#[tauri::command]
#[specta::specta]
pub async fn copy_assets(app: tauri::AppHandle, from: String, to: String, ids: Vec<String>) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        match app.state::<AssetStore>().copy(&from, &to, &ids) {
            Ok(missing) if missing.is_empty() => true,
            Ok(missing) => {
                display_error(RnpfError::MissingAsset(missing.join(", ")).into());
                false
            }
            Err(e) => {
                display_error(e.into());
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}

/// Forgets a closed tab's attachments, deleting any unsaved ones.
#[tauri::command]
#[specta::specta]
pub async fn close_asset_session(app: tauri::AppHandle, session: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        app.state::<AssetStore>().close(&session);
    })
    .await;
}

#[tauri::command]
#[specta::specta]
pub fn new_note() -> NoteData {
    NoteData::default()
}

/// Saves over an existing file. Attachments come from the session (`assets`),
/// not from the frontend.
#[tauri::command]
#[specta::specta]
pub async fn save_note(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
    path: String,
    preview: Option<String>,
) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&path);

        match save(&app, &assets, path, &note_data, preview) {
            Ok(_) => true,
            Err(e) => {
                eprintln!("An error occurred while saving a note: {e}");
                display_error(e.into());
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}

fn sanitize_note_id(id: &str) -> Option<&str> {
    if id.is_empty() || id.len() > 128 {
        return None;
    }

    if id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        Some(id)
    } else {
        None
    }
}

#[tauri::command]
#[specta::specta]
pub async fn save_note_to_storage(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
    preview: Option<String>,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = match crate::util::paths::data_dir(&app) {
            Ok(p) => p.join("notebooks"),
            Err(e) => {
                show_error(format!("Could not find application storage: {e}"));
                return None;
            }
        };

        if !path.exists()
            && let Err(e) = std::fs::create_dir_all(&path)
        {
            show_error(format!("Could not create notebooks directory: {e}"));
            return None;
        }

        let Some(safe_id) = sanitize_note_id(&note_data.meta.id) else {
            show_error(format!("'{}' is not a valid note ID", note_data.meta.id));
            return None;
        };
        let file_name = format!("{}.rnpf", safe_id);
        let full_path = path.join(file_name);

        if let Err(e) = save(&app, &assets, &full_path, &note_data, preview) {
            display_error(e.into());
            return None;
        };

        Some(full_path.to_str()?.to_string())
    })
    .await
    .ok()
    .flatten()
}

/// Save As. The session's attachments are copied from its current file and
/// cache into the new one, which becomes the session's file.
#[tauri::command]
#[specta::specta]
pub async fn save_note_dialog(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
    preview: Option<String>,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = app
            .dialog()
            .file()
            .add_filter("RedNotes Plus File", &["rnpf"])
            .set_picker_mode(tauri_plugin_dialog::PickerMode::Document)
            .blocking_save_file()?;

        let path = match path.as_path() {
            Some(p) => p,
            None => {
                show_dialog(DialogType::Warning, "Selection aborted".into());
                return None;
            }
        };
        if let Err(e) = save(&app, &assets, path, &note_data, preview) {
            display_error(e.into());
            return None;
        };

        Some(path.to_string_lossy().into())
    })
    .await
    .ok()
    .flatten()
}

/// `preview` is a PNG data URL of the first page, shown by the file browser.
fn save(
    app: &AppHandle,
    session: &str,
    path: &Path,
    note_data: &NoteData,
    preview: Option<String>,
) -> Result<(), RnpfError> {
    crate::commands::keep_version(app, path, false);
    app.state::<AssetStore>()
        .save(session, path, note_data, preview.as_deref())?;
    crate::commands::touch_recent(app, &path.to_string_lossy());
    Ok(())
}

/// Whether `path` is a note in the notebooks folder (a library note) rather
/// than an external file. For a tab whose file changed (Save As).
#[tauri::command]
#[specta::specta]
pub async fn is_library_note(app: tauri::AppHandle, path: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || crate::commands::is_in_library(&app, Path::new(&path)))
        .await
        .unwrap_or(false)
}

/// "Share .rnpf…": asks where to save, then writes `note_data` (a clean
/// copy the frontend prepared: fresh id, view reset, private details left
/// out) with the attachments it uses. The tab's own file is untouched.
#[tauri::command]
#[specta::specta]
pub async fn share_note(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
    preview: Option<String>,
    file_name: String,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = app
            .dialog()
            .file()
            .add_filter("RedNotes Plus File", &["rnpf"])
            .set_file_name(file_name)
            .blocking_save_file()?;
        let path = path.as_path()?;
        if let Err(e) = app
            .state::<AssetStore>()
            .write_copy(&assets, path, &note_data, preview.as_deref())
        {
            display_error(e.into());
            return None;
        }
        Some(path.to_string_lossy().into())
    })
    .await
    .ok()
    .flatten()
}

/// Serializes `note_data` (with its used attachments from `assets`) into `.rnpf`
/// archive bytes and returns them as base64, for embedding inside exported
/// PDF/PNG/SVG files. Leaves the tab's own file untouched.
#[tauri::command]
#[specta::specta]
pub async fn pack_note_bytes(
    app: tauri::AppHandle,
    assets: String,
    note_data: NoteData,
) -> Option<String> {
    use base64::{Engine, engine::general_purpose::STANDARD as BASE64};

    tauri::async_runtime::spawn_blocking(move || {
        let tmp = std::env::temp_dir().join(format!("rednotes-embed-{}.rnpf", uuid::Uuid::new_v4()));
        let res = app
            .state::<AssetStore>()
            .write_copy(&assets, &tmp, &note_data, None)
            .and_then(|()| std::fs::read(&tmp).map_err(RnpfError::from));
        let _ = std::fs::remove_file(&tmp);
        match res {
            Ok(bytes) => Some(BASE64.encode(bytes)),
            Err(e) => {
                display_error(e.into());
                None
            }
        }
    })
    .await
    .ok()
    .flatten()
}

/// Opens an `.rnpf` archive extracted from an exported PDF/PNG/SVG as a fresh
/// unsaved editable notebook (with a new `meta.id` and its own asset session).
#[tauri::command]
#[specta::specta]
pub async fn open_embedded_note(app: tauri::AppHandle, data_base64: String) -> Option<OpenData> {
    use base64::{Engine, engine::general_purpose::STANDARD as BASE64};

    tauri::async_runtime::spawn_blocking(move || {
        let bytes = match BASE64.decode(data_base64) {
            Ok(b) => b,
            Err(e) => {
                show_error(format!("Could not decode embedded notebook: {e}"));
                return None;
            }
        };
        let cache_dir = crate::util::paths::cache_dir(&app)
            .unwrap_or_else(|_| std::env::temp_dir())
            .join("embedded");
        let _ = std::fs::create_dir_all(&cache_dir);
        let tmp = cache_dir.join(format!("{}.rnpf", uuid::Uuid::new_v4()));
        if let Err(e) = std::fs::write(&tmp, bytes) {
            show_error(format!("Could not stage embedded notebook: {e}"));
            return None;
        }
        let archive = match Rnpf::new(&tmp) {
            Ok(a) => a,
            Err(e) => {
                display_error(e.into());
                return None;
            }
        };
        let mut data = match archive.build_data() {
            Ok(d) => d,
            Err(e) => {
                display_error(e.into());
                return None;
            }
        };
        let assets = match app.state::<AssetStore>().open(&tmp, &archive) {
            Ok(s) => s,
            Err(e) => {
                display_error(e.into());
                return None;
            }
        };
        // Fresh id + empty path so the opened notebook is unsaved and never overwrites
        // an existing library note. External: not in the library until saved there,
        // which the editor's banner offers.
        data.meta.id = uuid::Uuid::new_v4().to_string();
        Some(OpenData {
            is_external: true,
            path: String::new(),
            note_data: data,
            assets,
        })
    })
    .await
    .ok()
    .flatten()
}
