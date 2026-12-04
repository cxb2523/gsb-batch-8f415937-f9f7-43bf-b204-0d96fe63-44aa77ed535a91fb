use std::fs::create_dir_all;
use std::path::{Path, PathBuf};

use common::io::index::{FileProblem, build_index};
use common::io::organize_index::EntryType;
use common::structs::defaults::Defaults;
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::Manager;

use crate::util::{dialog::show_error, paths};

/// The notebooks folder: its notes as a tree, plus the files that could not
/// be read, which the Problems page lists.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Notebooks {
    pub root: EntryType,
    pub problems: Vec<FileProblem>,
}

pub(crate) fn notebooks_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|p| p.join("notebooks"))
}

#[tauri::command]
#[specta::specta]
pub fn get_defaults() -> Defaults {
    Defaults::new()
}

#[tauri::command]
#[specta::specta]
// Indexes the notes in the main notes directory
pub async fn get_notebooks(app: tauri::AppHandle) -> Option<Notebooks> {
    let path = match paths::data_dir(&app) {
        Ok(p) => p.join("notebooks"),
        Err(e) => {
            show_error(format!("Application storage could not be found: {e}"));
            return None;
        }
    };

    tauri::async_runtime::spawn_blocking(move || {
        if path.exists() && !path.is_dir() {
            show_error(format!(
                "The path {} is a file, not a folder. The notebooks could not be indexed.",
                path.display()
            ));
            return None;
        }

        if !path.exists()
            && let Err(e) = create_dir_all(&path)
        {
            show_error(format!("Could not create notebooks directory: {e}"));
            return None;
        }

        match build_index(&path) {
            // Broken files are reported, not shown as one dialog each: the
            // Problems page explains them and offers to fix them.
            Ok((success, errors)) => Some(Notebooks {
                root: EntryType::from_index(success),
                problems: errors
                    .iter()
                    .map(|(path, error)| FileProblem::new(path, error))
                    .collect(),
            }),
            Err(e) => {
                show_error(format!("Could not index notebooks: {e}"));
                None
            }
        }
    })
    .await
    .ok()
    .flatten()
}

/// Moves a note file to the system trash (Recycle Bin on Windows), so it can
/// be restored. Only `.rnpf` files inside the notebooks folder are accepted:
/// the path comes from the UI, and this must never become "delete any file".
#[tauri::command]
#[specta::specta]
pub async fn trash_note_file(app: tauri::AppHandle, path: String) -> bool {
    let Some(dir) = notebooks_dir(&app) else {
        show_error("Application storage could not be found.".into());
        return false;
    };

    tauri::async_runtime::spawn_blocking(move || match checked_note_path(&dir, Path::new(&path)) {
        Some(file) => match trash::delete(&file) {
            Ok(()) => true,
            Err(e) => {
                show_error(format!("Could not move {} to the trash: {e}", file.display()));
                false
            }
        },
        None => {
            show_error(format!("{path} is not a note in your notebooks folder."));
            false
        }
    })
    .await
    .unwrap_or(false)
}

/// The canonical path if `path` is an existing `.rnpf` file inside `dir`
/// (symlinks and `..` resolved before comparing), otherwise `None`.
pub(crate) fn checked_note_path(dir: &Path, path: &Path) -> Option<PathBuf> {
    let dir = dir.canonicalize().ok()?;
    let file = path.canonicalize().ok()?;
    let is_note = file
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("rnpf"));

    (is_note && file.is_file() && file.starts_with(&dir)).then_some(file)
}

#[cfg(test)]
mod tests {
    use super::checked_note_path;

    #[test]
    fn only_notes_inside_the_folder_are_accepted() {
        let root = std::env::temp_dir().join(format!("rn-trash-{}", uuid::Uuid::new_v4()));
        let dir = root.join("notebooks");
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("sub/a.rnpf"), b"").unwrap();
        std::fs::write(dir.join("b.txt"), b"").unwrap();
        std::fs::write(root.join("outside.rnpf"), b"").unwrap();

        assert!(checked_note_path(&dir, &dir.join("sub/a.rnpf")).is_some());
        assert!(checked_note_path(&dir, &dir.join("b.txt")).is_none(), "not a note");
        assert!(checked_note_path(&dir, &root.join("outside.rnpf")).is_none(), "outside");
        assert!(
            checked_note_path(&dir, &dir.join("../outside.rnpf")).is_none(),
            "no escaping with .."
        );
        assert!(checked_note_path(&dir, &dir.join("missing.rnpf")).is_none());

        std::fs::remove_dir_all(root).unwrap();
    }
}

/// Notes and pages matching `query` (every word; case and accents ignored),
/// by title, folder, tags, page and section names, typed text and imported
/// PDF text. At most 50 hits; see `common::io::search`.
#[tauri::command]
#[specta::specta]
pub async fn search_notes(app: tauri::AppHandle, query: String) -> Vec<common::io::search::SearchHit> {
    let Some(dir) = notebooks_dir(&app) else {
        return vec![];
    };
    tauri::async_runtime::spawn_blocking(move || app.state::<crate::search::SearchCache>().search(&dir, &query, 50))
        .await
        .unwrap_or_default()
}
