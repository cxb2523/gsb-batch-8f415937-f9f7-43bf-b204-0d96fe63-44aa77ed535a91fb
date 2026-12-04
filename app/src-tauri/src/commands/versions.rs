//! Version history: earlier saves of a note, kept by `common::io::versions`
//! in `<app data>/versions/<note id>/`.

use std::path::{Path, PathBuf};

use common::{
    io::{
        archive::{AssetSources, Rnpf, RnpfError},
        versions,
    },
    structs::data::Meta,
};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::AppHandle;

use crate::{
    commands::{notebooks_dir, notes::open_single},
    structs::OpenData,
    util::{dialog::show_error, paths},
};

/// One earlier version of a note, as the history dialog lists it.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct NoteVersion {
    pub id: String,
    /// When the note was saved like this, in ms since the epoch.
    pub saved_at: f64,
    /// Size of the file, in bytes.
    pub size: f64,
    /// Its first page, as a PNG data URL, if the file has one.
    pub preview: Option<String>,
}

fn versions_root(app: &AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|p| p.join("versions"))
}

/// The id of the note in `file`.
fn note_id(file: &Path) -> Result<String, RnpfError> {
    Ok(Rnpf::new(file)?.get_meta()?.id)
}

/// The directory of the versions of the note in `file`.
fn dir_for(app: &AppHandle, file: &Path) -> Result<PathBuf, RnpfError> {
    let root = versions_root(app).ok_or(RnpfError::InvalidPath)?;
    versions::note_dir(&root, &note_id(file)?).ok_or(RnpfError::InvalidFile)
}

/// Before a save replaces `path`: keeps the file as it is as a version (at
/// most every few minutes, see `versions::record`). Never fails the save:
/// a note that cannot be read here (damaged) is still saved over.
pub(crate) fn keep_version(app: &AppHandle, path: &Path, force: bool) {
    if !path.exists() {
        return;
    }
    let settings = crate::commands::settings::load_settings(app);
    if !settings.version_history && !force {
        return;
    }
    let max_age = versions::max_age_ms(settings.version_history_days);
    let result = dir_for(app, path)
        .and_then(|dir| Ok(versions::record_with_max_age(&dir, path, force, versions::now_ms(), max_age)?));
    if let Err(e) = result {
        eprintln!("Could not keep a version of {}: {e}", path.display());
    }
}

/// Thins out every note's versions; run once at startup, off the main thread.
pub(crate) fn prune_versions(app: &AppHandle) {
    let settings = crate::commands::settings::load_settings(app);
    let max_age = versions::max_age_ms(settings.version_history_days);
    if let Some(root) = versions_root(app)
        && let Err(e) = versions::prune_all_with_max_age(&root, versions::now_ms(), max_age)
    {
        eprintln!("Could not prune note versions: {e}");
    }
}

/// The earlier versions of the note at `path`, newest first.
#[tauri::command]
#[specta::specta]
pub async fn list_versions(app: AppHandle, path: String) -> Vec<NoteVersion> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = (|| -> Result<Vec<NoteVersion>, RnpfError> {
            let dir = dir_for(&app, Path::new(&path))?;
            Ok(versions::list(&dir)?
                .into_iter()
                .map(|v| NoteVersion {
                    id: v.id(),
                    saved_at: v.saved_at as f64,
                    size: v.size as f64,
                    preview: Rnpf::new(&v.path).ok().and_then(|a| a.get_preview()),
                })
                .collect())
        })();
        result.unwrap_or_else(|e| {
            show_error(format!("Could not read the version history: {e}"));
            Vec::new()
        })
    })
    .await
    .unwrap_or_default()
}

/// The stored file of version `id` of the note at `path`.
fn version_file(app: &AppHandle, path: &Path, id: &str) -> Result<PathBuf, RnpfError> {
    let dir = dir_for(app, path)?;
    versions::find(&dir, id)?
        .map(|v| v.path)
        .ok_or_else(|| RnpfError::FileError(std::io::Error::new(std::io::ErrorKind::NotFound, "That version no longer exists")))
}

/// Puts version `id` of the note at `path` into the library as a new note
/// ("Title (version of <date>)", new id, same folder) and opens it. The
/// note itself is left as it is.
#[tauri::command]
#[specta::specta]
pub async fn open_version_copy(app: AppHandle, path: String, id: String) -> Option<OpenData> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = (|| -> Result<OpenData, RnpfError> {
            let source = version_file(&app, Path::new(&path), &id)?;
            let dir = notebooks_dir(&app).ok_or(RnpfError::InvalidPath)?;
            let archive = Rnpf::new(&source)?;
            let mut data = archive.build_data()?;
            let preview = archive.get_preview();
            drop(archive);

            let fresh = Meta::new(format!("{} (version of {})", data.meta.title, versions::label(&id)));
            data.meta = Meta {
                folder: data.meta.folder.take(),
                tags: std::mem::take(&mut data.meta.tags),
                ..fresh
            };
            let target = dir.join(format!("{}.rnpf", data.meta.id));
            Rnpf::create_from_data(&target, &data, preview.as_deref(), AssetSources::archive(&source))?;
            open_single(&target)
        })();
        result
            .map_err(|e| show_error(format!("Could not open that version: {e}")))
            .ok()
    })
    .await
    .ok()
    .flatten()
}

/// Replaces the note at `path` with version `id`. The note as it was is
/// kept as a version first, so this can be undone the same way. Its title,
/// folder and tags stay as they are now. The note must not be open: the
/// frontend closes its tab first and opens it again afterwards.
#[tauri::command]
#[specta::specta]
pub async fn restore_version(app: AppHandle, path: String, id: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&path);
        let result = (|| -> Result<(), RnpfError> {
            let source = version_file(&app, path, &id)?;
            let current = Rnpf::new(path)?.get_meta()?;
            keep_version(&app, path, true);

            // Written next to the note, then renamed over it, so a failure
            // leaves the note as it was.
            let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
            name.push(format!(".restore-{}", uuid::Uuid::new_v4()));
            let tmp = path.with_file_name(name);
            let restored = (|| -> Result<(), RnpfError> {
                std::fs::copy(&source, &tmp)?;
                Rnpf::update_meta(&tmp, |m| {
                    *m = current;
                    m.update_edited_at();
                })?;
                std::fs::rename(&tmp, path)?;
                Ok(())
            })();
            if restored.is_err() {
                let _ = std::fs::remove_file(&tmp);
            }
            restored
        })();
        match result {
            Ok(()) => {
                crate::commands::touch_recent(&app, &path.to_string_lossy());
                true
            }
            Err(e) => {
                show_error(format!("Could not restore that version: {e}"));
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}
