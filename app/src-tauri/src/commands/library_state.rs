//! Recent and pinned notebooks, kept in `data.json` (like the jot notes).
//!
//! Both are lists of file paths, so they work for library notes and for
//! external `.rnpf` files alike, and pinning never rewrites a note's
//! archive (no dirty tab, nothing leaks into a shared copy). Entries are
//! resolved with a header read (`index_file`) when listed; files that are
//! gone drop out of the recent list.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use common::io::index::{File, build_index, index_file, normalize_folder};
use serde::{Deserialize, Serialize};
use serde_json::json;
use specta::Type;

use crate::util::paths;

use super::data::{checked_note_path, notebooks_dir};
use super::library::rebase;

const RECENT_KEY: &str = "recentFiles";
const PINNED_KEY: &str = "pinnedFiles";
const FOLDER_ORDER_KEY: &str = "folderOrder";
/// The recent list keeps this many files.
const MAX_RECENT: usize = 20;
/// A first run starts the recent list with the most recently edited notes.
const SEED_RECENT: usize = 6;

/// Serializes the read-modify-write of the lists: opens and saves touch the
/// recent list from worker threads at the same time.
pub(crate) static DATA_LOCK: Mutex<()> = Mutex::new(());

/// A recent or pinned notebook, as the dashboard shows it.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct LibraryEntry {
    pub file: File,
    /// Outside the notebooks folder: shown with an "External" badge, and the
    /// library commands (rename, move, ...) do not apply to it.
    pub external: bool,
}

/// Whether `path` is a note inside the notebooks folder.
pub(crate) fn is_in_library(app: &tauri::AppHandle, path: &Path) -> bool {
    notebooks_dir(app).is_some_and(|dir| checked_note_path(&dir, path).is_some())
}

/// Paths are compared the way the file system does: case-insensitively on
/// Windows, where the same file can arrive spelled differently (a drop vs
/// the dashboard).
fn same_path(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        a.replace('/', "\\").eq_ignore_ascii_case(&b.replace('/', "\\"))
    } else {
        a == b
    }
}

fn load(app: &tauri::AppHandle, key: &str) -> Option<Vec<String>> {
    let store = paths::open_store(app).ok()?;
    let list = store.get(key).and_then(|v| serde_json::from_value(v).ok());
    store.close_resource();
    list
}

fn save(app: &tauri::AppHandle, key: &str, list: &[String]) {
    let Ok(store) = paths::open_store(app) else {
        return;
    };
    store.set(key, json!(list));
    if let Err(e) = store.save() {
        eprintln!("Could not save {key}: {e}");
    }
    store.close_resource();
}

/// Puts `path` at the top of the recent list (on open and save). Does not
/// write when it is already there, so autosave costs nothing.
pub(crate) fn touch_recent(app: &tauri::AppHandle, path: &str) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load(app, RECENT_KEY).unwrap_or_default();
    if list.first().is_some_and(|p| same_path(p, path)) {
        return;
    }
    list.retain(|p| !same_path(p, path));
    list.insert(0, path.to_string());
    list.truncate(MAX_RECENT);
    save(app, RECENT_KEY, &list);
}

fn entry(app: &tauri::AppHandle, path: &str) -> Option<LibraryEntry> {
    let file = index_file(Path::new(path)).ok()?;
    Some(LibraryEntry {
        external: !is_in_library(app, Path::new(path)),
        file,
    })
}

/// The recent list, newest first. Files that are gone are dropped from
/// it; one that exists but cannot be read right now (an autosave replacing
/// it, a locked file) is only left out of this listing. On first use the
/// list is seeded with the most recently edited library notes.
#[tauri::command]
#[specta::specta]
pub async fn get_recent_files(app: tauri::AppHandle) -> Vec<LibraryEntry> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let stored = load(&app, RECENT_KEY);
        let seeded = stored.is_none();
        let list = match stored {
            Some(list) => list,
            None => {
                let mut files = notebooks_dir(&app)
                    .and_then(|dir| build_index(&dir).ok())
                    .map(|(files, _)| files)
                    .unwrap_or_default();
                files.sort_by_key(|f| std::cmp::Reverse(f.edited_at));
                files.into_iter().take(SEED_RECENT).map(|f| f.path).collect()
            }
        };
        let entries: Vec<(String, Option<LibraryEntry>)> =
            list.into_iter().map(|p| { let e = entry(&app, &p); (p, e) }).collect();
        let kept: Vec<String> = entries
            .iter()
            .filter(|(p, e)| e.is_some() || Path::new(p).exists())
            .map(|(p, _)| p.clone())
            .collect();
        if seeded || kept.len() != entries.len() {
            save(&app, RECENT_KEY, &kept);
        }
        entries.into_iter().filter_map(|(_, e)| e).collect()
    })
    .await
    .unwrap_or_default()
}

/// Drops a notebook from the recent list. The file itself is untouched.
#[tauri::command]
#[specta::specta]
pub fn remove_recent_file(app: tauri::AppHandle, path: String) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load(&app, RECENT_KEY).unwrap_or_default();
    list.retain(|p| !same_path(p, &path));
    save(&app, RECENT_KEY, &list);
}

/// Empties the recent list (it stays empty: no seeding again).
#[tauri::command]
#[specta::specta]
pub fn clear_recent_files(app: tauri::AppHandle) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    save(&app, RECENT_KEY, &[]);
}

/// The pinned notebooks, in the order they were pinned. A pinned file that
/// cannot be read right now (an unplugged drive) is not listed but stays
/// pinned.
#[tauri::command]
#[specta::specta]
pub async fn get_pinned_files(app: tauri::AppHandle) -> Vec<LibraryEntry> {
    tauri::async_runtime::spawn_blocking(move || {
        let list = {
            let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            load(&app, PINNED_KEY).unwrap_or_default()
        };
        list.iter().filter_map(|p| entry(&app, p)).collect()
    })
    .await
    .unwrap_or_default()
}

/// Pins or unpins a notebook.
#[tauri::command]
#[specta::specta]
pub fn set_pinned_file(app: tauri::AppHandle, path: String, pinned: bool) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = load(&app, PINNED_KEY).unwrap_or_default();
    list.retain(|p| !same_path(p, &path));
    if pinned {
        list.push(path);
    }
    save(&app, PINNED_KEY, &list);
}

fn load_orders(app: &tauri::AppHandle) -> HashMap<String, Vec<String>> {
    let Some(store) = paths::open_store(app).ok() else {
        return HashMap::new();
    };
    let orders = store
        .get(FOLDER_ORDER_KEY)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    store.close_resource();
    orders
}

fn save_orders(app: &tauri::AppHandle, orders: &HashMap<String, Vec<String>>) {
    let Ok(store) = paths::open_store(app) else {
        return;
    };
    store.set(FOLDER_ORDER_KEY, json!(orders));
    if let Err(e) = store.save() {
        eprintln!("Could not save {FOLDER_ORDER_KEY}: {e}");
    }
    store.close_resource();
}

/// Custom notebook order per folder (folder path -> ordered file paths; `""` is
/// the top level), kept in `data.json` so reordering never rewrites archives.
#[tauri::command]
#[specta::specta]
pub fn get_folder_orders(app: tauri::AppHandle) -> HashMap<String, Vec<String>> {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    load_orders(&app)
}

/// Saves a folder's custom notebook order (empty list clears it).
#[tauri::command]
#[specta::specta]
pub fn set_folder_order(app: tauri::AppHandle, folder: String, paths: Vec<String>) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let key = normalize_folder(folder);
    let mut orders = load_orders(&app);
    if paths.is_empty() {
        orders.remove(&key);
    } else {
        orders.insert(key, paths);
    }
    save_orders(&app, &orders);
}

/// Follows a folder rename so any custom order inside `from` moves to `to`.
pub(crate) fn rebase_folder_orders(app: &tauri::AppHandle, from: &str, to: &str) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let orders = load_orders(app);
    if orders.is_empty() {
        return;
    }
    let mut changed = false;
    let mut next: HashMap<String, Vec<String>> = HashMap::with_capacity(orders.len());
    for (folder, paths) in orders {
        if let Some(rebased) = rebase(&folder, from, to) {
            changed = true;
            next.entry(rebased).or_default().extend(paths);
        } else {
            next.insert(folder, paths);
        }
    }
    if changed {
        save_orders(app, &next);
    }
}

#[cfg(test)]
mod tests {
    use super::same_path;

    #[test]
    fn compares_paths_like_the_file_system() {
        assert!(same_path("/a/b.rnpf", "/a/b.rnpf"));
        assert!(!same_path("/a/b.rnpf", "/a/c.rnpf"));
        if cfg!(windows) {
            assert!(same_path(r"C:\Notes\A.rnpf", "c:/notes/a.RNPF"));
        }
    }
}
