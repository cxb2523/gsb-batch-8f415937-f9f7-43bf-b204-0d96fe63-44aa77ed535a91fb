use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_with::{DisplayFromStr, serde_as};
use specta::Type;

use crate::io::index::normalize_folder;

#[serde_as]
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Meta {
    // u64 seconds can exceed JS's safe integer range in principle, so they
    // travel as strings (serde) and are typed as strings (specta).
    #[serde_as(as = "DisplayFromStr")]
    #[specta(type = String)]
    pub created_at: u64,
    #[serde_as(as = "DisplayFromStr")]
    #[specta(type = String)]
    pub edited_at: u64,
    pub id: String,
    pub folder: Option<String>,
    pub tags: Vec<String>,
    pub title: String,
}

impl Meta {
    pub fn new(title: String) -> Self {
        Self {
            created_at: duration_now(),
            edited_at: duration_now(),
            folder: None,
            id: uuid::Uuid::new_v4().to_string(),
            tags: Vec::new(),
            title,
        }
    }

    pub fn update_edited_at(&mut self) {
        self.edited_at = duration_now();
    }

    pub fn normalize_folder(&mut self) {
        if let Some(folder) = self.folder.take() {
            let normalized = normalize_folder(folder);
            if !normalized.is_empty() {
                self.folder = Some(normalized);
            }
        }
    }
}

impl Default for Meta {
    fn default() -> Self {
        Self::new(chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string())
    }
}

fn duration_now() -> u64 {
    let Ok(time) = SystemTime::now().duration_since(UNIX_EPOCH) else {
        return 0;
    };

    time.as_secs()
}

/// Tags as stored: trimmed, without a leading "#", no empty ones, and each
/// only once (ignoring case; the first spelling wins), in the given order.
pub fn normalize_tags(tags: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        let t = t.trim().trim_start_matches('#').trim().to_string();
        if !t.is_empty() && !out.iter().any(|o| o.to_lowercase() == t.to_lowercase()) {
            out.push(t);
        }
    }
    out
}

#[cfg(test)]
mod tag_tests {
    use super::normalize_tags;

    #[test]
    fn cleans_up_tags() {
        let tags = ["  Mathe ", "#exam", "", "mathe", "Exam", "Physik"].map(String::from).to_vec();
        assert_eq!(normalize_tags(tags), ["Mathe", "exam", "Physik"]);
    }
}
