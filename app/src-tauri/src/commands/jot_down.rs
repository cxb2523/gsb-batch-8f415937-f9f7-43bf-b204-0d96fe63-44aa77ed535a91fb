use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;
use uuid::Uuid;

use super::library_state::DATA_LOCK;

use crate::util::{dialog::show_error, paths};

/// A lightweight reference from a jot note to a specific page in a notebook.
/// Stored only in `data.json`, never in the `.rnpf` file.
#[derive(Clone, Debug, PartialEq, Type, Serialize, Deserialize)]
pub struct JotPageRef {
    pub path: String,
    pub note_id: String,
    pub note_title: String,
    pub page_id: String,
    pub page_number: u32,
}

#[derive(Clone, Debug, PartialEq, Type, Serialize, Deserialize)]
pub struct JotNote {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub done: bool,
    /// Optional due/reminder date (milliseconds since Unix epoch).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_at: Option<f64>,
    /// Optional reference to a notebook page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_ref: Option<JotPageRef>,
}

fn parse_jot_value(v: Value) -> Option<JotNote> {
    match v {
        Value::String(text) => Some(JotNote {
            id: Uuid::new_v4().to_string(),
            text,
            done: false,
            due_at: None,
            page_ref: None,
        }),
        Value::Object(mut map) => {
            if !map.contains_key("id") {
                map.insert("id".into(), Value::String(Uuid::new_v4().to_string()));
            }
            serde_json::from_value(Value::Object(map)).ok()
        }
        _ => None,
    }
}

fn load_jot_notes(app: &tauri::AppHandle) -> Vec<JotNote> {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(store) = paths::open_store(app) else {
        return Vec::new();
    };
    let notes = store
        .get("jotNotes")
        .and_then(|v| v.as_array().cloned())
        .map(|arr| arr.into_iter().filter_map(parse_jot_value).collect())
        .unwrap_or_default();
    store.close_resource();

    notes
}

fn save_jot_notes(app: &tauri::AppHandle, notes: &[JotNote]) {
    let _guard = DATA_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(store) = paths::open_store(app) else {
        show_error("Failed to open store while saving jot notes".into());
        return;
    };
    store.set("jotNotes", json!(notes));
    if let Err(e) = store.save() {
        show_error(format!("Failed to save jot notes: {e}"));
    };
    store.close_resource();
}

#[tauri::command]
#[specta::specta]
pub fn set_jot_notes(app: tauri::AppHandle, content: Vec<JotNote>) {
    save_jot_notes(&app, &content);
}

#[tauri::command]
#[specta::specta]
pub fn list_jot_notes(app: tauri::AppHandle) -> Vec<JotNote> {
    load_jot_notes(&app)
}
