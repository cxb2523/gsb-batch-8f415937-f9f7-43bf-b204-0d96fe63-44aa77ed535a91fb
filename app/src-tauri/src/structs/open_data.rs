use common::structs::data::NoteData;
use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Serialize, Deserialize, Debug, Clone, Type)]
pub struct OpenData {
    pub note_data: NoteData,
    pub path: String,
    /// The note's attachment session: its attachments are served at
    /// `rnasset://localhost/<assets>/<asset id>`, and saves name it.
    pub assets: String,
    /// The file is outside the notebooks folder (Downloads, a USB stick,
    /// "Open with"): it is not on the dashboard and not searched.
    pub is_external: bool,
}
