use std::path::{Path, PathBuf};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri_plugin_dialog::DialogExt;

use crate::util::dialog::show_error;

/// Asks where to save, then writes `data_base64` there. Used for PNG/PDF
/// export, which is rendered in the webview. Returns the chosen path, or
/// `None` if the user cancelled or writing failed (errors are shown).
#[tauri::command]
#[specta::specta]
pub async fn export_file(
    app: tauri::AppHandle,
    data_base64: String,
    file_name: String,
    filter_name: String,
    extension: String,
) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = app
            .dialog()
            .file()
            .add_filter(filter_name, &[extension.as_str()])
            .set_file_name(sanitize(&file_name))
            .blocking_save_file()?;

        let path = path.as_path()?;

        let bytes = match BASE64.decode(data_base64) {
            Ok(b) => b,
            Err(e) => {
                show_error(format!("Export failed, the data is invalid: {e}"));
                return None;
            }
        };

        if let Err(e) = std::fs::write(path, bytes) {
            show_error(format!("Could not write {}: {e}", path.display()));
            return None;
        }

        Some(path.to_string_lossy().into())
    })
    .await
    .ok()
    .flatten()
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ExportedFile {
    /// File name including extension, e.g. "Lecture 3 - 1.png".
    pub name: String,
    pub data_base64: String,
}

/// Asks for a folder, then writes every file into it. Existing files are
/// never overwritten: a clash gets " (2)", " (3)", ... appended. Returns the
/// path of the first file written, or `None` if cancelled or nothing could
/// be written.
#[tauri::command]
#[specta::specta]
pub async fn export_files(app: tauri::AppHandle, files: Vec<ExportedFile>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = app.dialog().file().blocking_pick_folder()?;
        let folder = folder.as_path()?.to_path_buf();

        // The first file written, so "Reveal in folder" shows the files
        // rather than the folder inside its parent.
        let mut first = None;
        for file in files {
            let bytes = match BASE64.decode(&file.data_base64) {
                Ok(b) => b,
                Err(e) => {
                    show_error(format!("Skipped {}: invalid data ({e})", file.name));
                    continue;
                }
            };

            let path = free_path(&folder, &sanitize(&file.name));
            match std::fs::write(&path, bytes) {
                Ok(_) => {
                    first.get_or_insert(path);
                }
                Err(e) => show_error(format!("Could not write {}: {e}", path.display())),
            }
        }

        first.map(|p| p.to_string_lossy().into())
    })
    .await
    .ok()
    .flatten()
}

/// Windows reserved device stems that cannot be used as file names even with an extension.
fn is_windows_reserved(stem: &str) -> bool {
    let upper = stem.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

/// Removes characters that are invalid in file names on Windows (the
/// strictest target), so a note title like "Bio: Cells" still exports.
fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '-' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        return "export".into();
    }
    let stem = trimmed.split('.').next().unwrap_or(trimmed).trim();
    if is_windows_reserved(stem) {
        format!("_{trimmed}")
    } else {
        trimmed.into()
    }
}

/// `folder/name`, or `folder/stem (n).ext` for the first `n` that is free.
fn free_path(folder: &Path, name: &str) -> PathBuf {
    let candidate = folder.join(name);
    if !candidate.exists() {
        return candidate;
    }

    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (name, String::new()),
    };

    (2..)
        .map(|n| folder.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .expect("an unbounded range always yields a free name")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_windows_names() {
        assert_eq!(sanitize("Bio: Cells/1?.png"), "Bio- Cells-1-.png");
        assert_eq!(sanitize("  ..."), "export");
        assert_eq!(sanitize("CON.png"), "_CON.png");
        assert_eq!(sanitize("nul"), "_nul");
    }

    #[test]
    fn finds_a_free_name() {
        let dir = std::env::temp_dir().join(format!("rn-export-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();

        assert_eq!(free_path(&dir, "a.png"), dir.join("a.png"));
        std::fs::write(dir.join("a.png"), b"").unwrap();
        assert_eq!(free_path(&dir, "a.png"), dir.join("a (2).png"));
        std::fs::write(dir.join("a (2).png"), b"").unwrap();
        assert_eq!(free_path(&dir, "a.png"), dir.join("a (3).png"));

        std::fs::remove_dir_all(dir).unwrap();
    }
}
