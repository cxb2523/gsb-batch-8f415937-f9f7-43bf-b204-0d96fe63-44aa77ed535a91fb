//! Plugins: `<data>/plugins/<id>/manifest.json` plus a single-file ES module.
//!
//! An enabled plugin runs in the editor's webview with the app's full
//! access, so enabling one is the user's decision alone:
//!
//! - Nothing is ever enabled by default.
//! - Only `enable_plugin` enables, and only after the user says yes in the
//!   `plugin-consent` window. Rust opens that window, plugins never load in
//!   it, and an answer counts only when it comes from a window with that
//!   label, which webview code cannot fake. An editor window cannot reach
//!   into it either: the webview may not create, script or navigate windows.
//!   A plugin can call `enable_plugin`, but the user still has to say yes
//!   in a window it cannot touch.
//! - Consent is stored by Rust in `<data>/plugin-consent.json`, which no
//!   frontend API can write (the webview has no fs or store permission).
//! - Consent names the plugin's id **and** a hash of its manifest and main
//!   file: changed code is a different plugin and is off until confirmed.
//! - `--safe-mode` loads none.
//!
//! Files are served read-only from `rnplugin://localhost/<id>/<path>`, and
//! only for enabled plugins.

use std::{
    collections::BTreeMap,
    fs,
    path::{Component, Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use specta::Type;
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    http::{Request, Response, StatusCode, header},
};
use tauri_specta::Event;

use crate::util::paths;

pub const SCHEME: &str = "rnplugin";
/// The plugin API this build offers; a manifest asking for another is refused.
pub const API_VERSION: u32 = 1;
const CONSENT_FILE: &str = "plugin-consent.json";
/// Label (and route) of the window that asks; see the module docs.
pub const CONSENT_WINDOW: &str = "plugin-consent";

/// The question the consent window is showing, and where its answer goes.
struct Pending {
    info: PluginInfo,
    answer: mpsc::Sender<bool>,
}

static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

fn pending() -> std::sync::MutexGuard<'static, Option<Pending>> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Sends `yes` to the waiting `enable_plugin`, once; later calls do nothing.
fn answer(yes: bool) {
    if let Some(p) = pending().take() {
        let _ = p.answer.send(yes);
    }
}

static SAFE_MODE: AtomicBool = AtomicBool::new(false);

/// Reads `--safe-mode` from the command line; call once at startup.
pub fn init_safe_mode() {
    SAFE_MODE.store(std::env::args().any(|a| a == "--safe-mode"), Ordering::Relaxed);
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    id: String,
    name: String,
    version: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    author: String,
    api_version: u32,
    #[serde(default = "default_main")]
    main: String,
}

fn default_main() -> String {
    "main.js".into()
}

/// One folder in the plugins directory, as Settings → Plugins lists it.
#[derive(Serialize, Deserialize, Debug, Clone, Type)]
pub struct PluginInfo {
    /// The folder name; also the manifest's id when it could be read.
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    /// The module to import, relative to the plugin folder.
    pub main: String,
    pub enabled: bool,
    /// Why the plugin cannot run (unreadable manifest, other API version, ...).
    pub error: Option<String>,
    /// Hash of its manifest and main file (what consent is bound to); a
    /// window reloads a plugin it has loaded when this changes.
    pub fingerprint: Option<String>,
}

/// The enabled set changed; every window loads or unloads to match.
#[derive(Serialize, Deserialize, Debug, Clone, Type, Event)]
pub struct PluginsChanged;

fn plugins_dir(app: &AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|d| d.join("plugins"))
}

fn consent_path(app: &AppHandle) -> Option<PathBuf> {
    paths::data_dir(app).ok().map(|d| d.join(CONSENT_FILE))
}

/// Plugin id → fingerprint of the code the user agreed to.
fn read_consent(app: &AppHandle) -> BTreeMap<String, String> {
    consent_path(app)
        .and_then(|p| fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn write_consent(app: &AppHandle, consent: &BTreeMap<String, String>) -> anyhow::Result<()> {
    let path = consent_path(app).ok_or_else(|| anyhow::anyhow!("no data folder"))?;
    fs::write(path, serde_json::to_vec_pretty(consent)?)?;
    Ok(())
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// `rel` inside `root`, refusing absolute paths and `..`.
fn inside(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    rel.components()
        .all(|c| matches!(c, Component::Normal(_)))
        .then(|| root.join(rel))
}

/// Hash of the manifest and the main module, the code consent applies to.
fn fingerprint(dir: &Path, main: &str) -> Option<String> {
    let mut hash = Sha256::new();
    hash.update(fs::read(dir.join("manifest.json")).ok()?);
    hash.update([0]);
    hash.update(fs::read(inside(dir, main)?).ok()?);
    Some(format!("{:x}", hash.finalize()))
}

/// A plugin folder read from disk, with its fingerprint when it is runnable.
struct Found {
    info: PluginInfo,
    fingerprint: Option<String>,
}

fn read_plugin(dir: &Path, consent: &BTreeMap<String, String>) -> Found {
    let id = dir.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut info = PluginInfo {
        id: id.clone(),
        name: id.clone(),
        version: String::new(),
        description: String::new(),
        author: String::new(),
        main: default_main(),
        enabled: false,
        error: None,
        fingerprint: None,
    };
    let manifest = fs::read(dir.join("manifest.json"))
        .map_err(|e| format!("manifest.json could not be read: {e}"))
        .and_then(|b| {
            serde_json::from_slice::<Manifest>(&b).map_err(|e| format!("manifest.json is not valid: {e}"))
        });
    let m = match manifest {
        Ok(m) => m,
        Err(e) => {
            info.error = Some(e);
            return Found { info, fingerprint: None };
        }
    };
    info.name = m.name;
    info.version = m.version;
    info.description = m.description;
    info.author = m.author;
    info.main = m.main;
    info.error = if !valid_id(&id) {
        Some("The folder name must be lowercase letters, digits and dashes.".into())
    } else if m.id != id {
        Some(format!("The manifest's id \"{}\" does not match its folder \"{id}\".", m.id))
    } else if m.api_version != API_VERSION {
        Some(format!(
            "Made for plugin API {}, but this version of RedNotes Plus offers {API_VERSION}.",
            m.api_version
        ))
    } else if inside(dir, &info.main).is_none_or(|p| !p.is_file()) {
        Some(format!("Its main file \"{}\" is missing.", info.main))
    } else {
        None
    };
    let fingerprint = info.error.is_none().then(|| fingerprint(dir, &info.main)).flatten();
    info.enabled = fingerprint.is_some() && consent.get(&id) == fingerprint.as_ref();
    info.fingerprint.clone_from(&fingerprint);
    Found { info, fingerprint }
}

fn scan(app: &AppHandle) -> Vec<Found> {
    let Some(root) = plugins_dir(app) else { return Vec::new() };
    let _ = fs::create_dir_all(&root);
    let consent = read_consent(app);
    let mut found: Vec<Found> = fs::read_dir(&root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| read_plugin(&e.path(), &consent))
        .collect();
    found.sort_by_key(|f| f.info.name.to_lowercase());
    found
}

fn is_enabled(app: &AppHandle, id: &str) -> bool {
    let Some(dir) = plugins_dir(app).map(|r| r.join(id)) else { return false };
    valid_id(id) && read_plugin(&dir, &read_consent(app)).info.enabled
}

/// Every plugin folder, enabled or not.
#[tauri::command]
#[specta::specta]
pub async fn list_plugins(app: AppHandle) -> Vec<PluginInfo> {
    tauri::async_runtime::spawn_blocking(move || scan(&app).into_iter().map(|f| f.info).collect())
        .await
        .unwrap_or_default()
}

/// The plugins this window should load: none in safe mode.
#[tauri::command]
#[specta::specta]
pub async fn enabled_plugins(app: AppHandle) -> Vec<PluginInfo> {
    if safe_mode() {
        return Vec::new();
    }
    list_plugins(app).await.into_iter().filter(|p| p.enabled).collect()
}

#[tauri::command]
#[specta::specta]
pub fn safe_mode() -> bool {
    SAFE_MODE.load(Ordering::Relaxed)
}

/// The plugins folder, created if missing, for "Open plugins folder".
#[tauri::command]
#[specta::specta]
pub fn plugins_folder(app: AppHandle) -> Option<String> {
    let dir = plugins_dir(&app)?;
    fs::create_dir_all(&dir).ok()?;
    Some(dir.to_string_lossy().into_owned())
}

/// Asks the user in the consent window, then enables `id`. Returns whether
/// it is enabled now.
#[tauri::command]
#[specta::specta]
pub async fn enable_plugin(app: AppHandle, id: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(found) = scan(&app).into_iter().find(|f| f.info.id == id) else { return false };
        if found.info.enabled {
            return true;
        }
        let (Some(print), None) = (found.fingerprint, &found.info.error) else { return false };

        let (tx, rx) = mpsc::channel();
        {
            let mut p = pending();
            // One question at a time; a second request only brings it forward.
            if p.is_some() {
                if let Some(w) = app.get_webview_window(CONSENT_WINDOW) {
                    let _ = w.set_focus();
                }
                return false;
            }
            *p = Some(Pending { info: found.info.clone(), answer: tx });
        }
        if let Err(e) = open_consent_window(&app) {
            eprintln!("Could not ask about plugin {id}: {e}");
            answer(false);
        }
        if !rx.recv().unwrap_or(false) {
            return false;
        }
        let mut consent = read_consent(&app);
        consent.insert(id, print);
        if let Err(e) = write_consent(&app, &consent) {
            eprintln!("Could not save plugin consent: {e}");
            return false;
        }
        let _ = PluginsChanged.emit(&app);
        true
    })
    .await
    .unwrap_or(false)
}

fn open_consent_window(app: &AppHandle) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, CONSENT_WINDOW, WebviewUrl::App(CONSENT_WINDOW.into()))
        .title("Enable plugin?")
        .inner_size(480.0, 360.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .decorations(false)
        .always_on_top(true)
        .center()
        .focused(true);
    #[cfg(desktop)]
    let builder = if let Some(dir) = paths::webview_data_dir() {
        builder.data_directory(dir)
    } else {
        builder
    };
    let window = builder.build()?;
    // Closed without an answer (Alt+F4, the app quitting): that is a no.
    window.on_window_event(|e| {
        if matches!(e, WindowEvent::Destroyed) {
            answer(false);
        }
    });
    Ok(())
}

/// What the consent window should ask; `None` for any other window.
#[tauri::command]
#[specta::specta]
pub fn plugin_consent_request(window: WebviewWindow) -> Option<PluginInfo> {
    if window.label() != CONSENT_WINDOW {
        return None;
    }
    pending().as_ref().map(|p| p.info.clone())
}

/// The consent window's answer. Ignored from any other window, so code in
/// an editor window cannot answer for the user.
#[tauri::command]
#[specta::specta]
pub fn answer_plugin_consent(window: WebviewWindow, enable: bool) {
    if window.label() != CONSENT_WINDOW {
        return;
    }
    answer(enable);
    let _ = window.close();
}

/// Turns `id` off. Needs no confirmation: it only takes access away.
#[tauri::command]
#[specta::specta]
pub async fn disable_plugin(app: AppHandle, id: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let mut consent = read_consent(&app);
        if consent.remove(&id).is_some() {
            if let Err(e) = write_consent(&app, &consent) {
                eprintln!("Could not save plugin consent: {e}");
            }
            let _ = PluginsChanged.emit(&app);
        }
    })
    .await;
}

/// Answers `rnplugin://localhost/<id>/<path>` from an enabled plugin's folder.
pub fn respond(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path().trim_start_matches('/');
    let file = path
        .split_once('/')
        .filter(|(id, _)| !safe_mode() && is_enabled(app, id))
        .and_then(|(id, rel)| inside(&plugins_dir(app)?.join(id), rel))
        .and_then(|p| Some((fs::read(&p).ok()?, p)));
    let Some((bytes, p)) = file else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new())
            .unwrap_or_default();
    };
    let mime = match p.extension().and_then(|e| e.to_str()) {
        Some("js" | "mjs") => "text/javascript",
        Some("css") => "text/css",
        Some("json") => "application/json",
        Some("wasm") => "application/wasm",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        _ => "application/octet-stream",
    };
    Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        // Reloading after an edit must not get the old module.
        .header(header::CACHE_CONTROL, "no-store")
        .body(bytes)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rn-plugin-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_plugin(root: &Path, id: &str, manifest_id: &str, api: u32) -> PathBuf {
        let dir = root.join(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("manifest.json"),
            format!(r#"{{"id":"{manifest_id}","name":"Test","version":"1.0.0","apiVersion":{api}}}"#),
        )
        .unwrap();
        fs::write(dir.join("main.js"), "export default () => {}").unwrap();
        dir
    }

    #[test]
    fn rejects_paths_leaving_the_folder() {
        let root = Path::new("/plugins/a");
        assert!(inside(root, "main.js").is_some());
        assert!(inside(root, "lib/x.js").is_some());
        assert!(inside(root, "../b/main.js").is_none());
        assert!(inside(root, "/etc/passwd").is_none());
    }

    #[test]
    fn plugins_are_off_without_consent() {
        let root = temp();
        let dir = write_plugin(&root, "hello", "hello", API_VERSION);
        let found = read_plugin(&dir, &BTreeMap::new());
        assert!(found.info.error.is_none());
        assert!(!found.info.enabled);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn consent_is_bound_to_the_code() {
        let root = temp();
        let dir = write_plugin(&root, "hello", "hello", API_VERSION);
        let print = read_plugin(&dir, &BTreeMap::new()).fingerprint.unwrap();
        let consent = BTreeMap::from([("hello".to_string(), print)]);
        assert!(read_plugin(&dir, &consent).info.enabled);

        fs::write(dir.join("main.js"), "export default () => { /* changed */ }").unwrap();
        assert!(!read_plugin(&dir, &consent).info.enabled);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_mismatched_ids_and_api_versions() {
        let root = temp();
        let wrong_id = write_plugin(&root, "a", "b", API_VERSION);
        assert!(read_plugin(&wrong_id, &BTreeMap::new()).info.error.is_some());
        let wrong_api = write_plugin(&root, "c", "c", API_VERSION + 1);
        assert!(read_plugin(&wrong_api, &BTreeMap::new()).info.error.is_some());
        let bad_name = write_plugin(&root, "Bad Name", "Bad Name", API_VERSION);
        assert!(read_plugin(&bad_name, &BTreeMap::new()).info.error.is_some());
        fs::remove_dir_all(root).unwrap();
    }
}
