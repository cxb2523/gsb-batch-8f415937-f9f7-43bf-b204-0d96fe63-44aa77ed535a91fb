//! Notes saved by `v0.1.0-alpha.3` and earlier, before the zip archive.
//!
//! Such a file is one gzip stream:
//!
//! ```text
//! "REDNOTES"   8 bytes
//! version      2 bytes (always 1)
//! id           u32 LE length + UTF-8
//! note         u32 LE length + MessagePack `Note`
//! state        u32 LE length + MessagePack `State`
//! ```
//!
//! The MessagePack came from `rmp_serde::to_vec`, which writes structs as
//! positional arrays: the `Legacy*` structs below mirror the alpha.3 types
//! field for field, and their field order *is* the format. Do not reorder.
//!
//! [`upgrade_in_place`] rewrites such a file as a current archive and keeps
//! the original next to it as `<name>.alpha3`. [`Rnpf::new`] calls it when a
//! file is not a zip archive, so every way of opening a note picks this up.

use std::{
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    io::{
        archive::{AssetSources, Rnpf, RnpfError},
        migrate::{migrate_content, migrate_state},
    },
    structs::data::{Content, Layer, LayerKind, Meta, NoteData, State, normalize_tags},
};

const MAGIC: &[u8; 8] = b"REDNOTES";
const MAX_ID_BYTES: u32 = 1024;
/// Matches the archive's cap on the `data` entry.
const MAX_PART_BYTES: u32 = 256 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
struct LegacyNote {
    title: String,
    tags: Vec<String>,
    pages: Vec<LegacyPage>,
    // Written as time elapsed since "now" (about 0), so not worth reading;
    // the file's modification time stands in for both.
    created_at: u32,
    edited_at: u32,
}

#[derive(Serialize, Deserialize)]
struct LegacyPage {
    layers: Vec<LegacyLayer>,
    width: f32,
    height: f32,
    name: String,
}

#[derive(Serialize, Deserialize)]
struct LegacyLayer {
    id: String,
    blocks: Vec<LegacyBlock>,
    visible: bool,
    locked: bool,
    name: String,
}

#[derive(Serialize, Deserialize)]
enum LegacyBlock {
    Stroke(LegacyStroke),
}

#[derive(Serialize, Deserialize)]
struct LegacyStroke {
    id: String,
    points: Vec<LegacyPoint>,
    color: String,
    thickness: f32,
}

#[derive(Serialize, Deserialize)]
struct LegacyPoint {
    x: f32,
    y: f32,
    pressure: f32,
}

#[derive(Serialize, Deserialize)]
struct LegacyState {
    zoom: f32,
    pan_x: f32,
    pan_y: f32,
    current_page: u32,
    current_layer: u32,
}

/// Rewrites an alpha.3 note at `path` as a current archive, keeping the
/// original as `<name>.alpha3`. `Ok(false)`: not an alpha.3 note, nothing
/// was touched.
pub fn upgrade_in_place(path: &Path) -> Result<bool, RnpfError> {
    let Some(note) = read(path)? else {
        return Ok(false);
    };

    std::fs::copy(path, backup_path(path))?;
    Rnpf::create_from_data(path, &note, None, AssetSources::NONE)?;
    Ok(true)
}

/// Reads an alpha.3 note. `Ok(None)` if the file does not start like one.
pub fn read(path: &Path) -> Result<Option<NoteData>, RnpfError> {
    let mut decoder = GzDecoder::new(File::open(path)?);

    let mut magic = [0u8; 8];
    if decoder.read_exact(&mut magic).is_err() || &magic != MAGIC {
        return Ok(None);
    }

    let mut version = [0u8; 2];
    decoder.read_exact(&mut version)?;

    let id = String::from_utf8(read_part(&mut decoder, MAX_ID_BYTES)?)
        .map_err(|_| RnpfError::InvalidFile)?;
    let note: LegacyNote = rmp_serde::from_slice(&read_part(&mut decoder, MAX_PART_BYTES)?)
        .map_err(|_| RnpfError::InvalidFile)?;
    let state: LegacyState = rmp_serde::from_slice(&read_part(&mut decoder, MAX_PART_BYTES)?)
        .map_err(|_| RnpfError::InvalidFile)?;

    let modified = std::fs::metadata(path)?
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs());

    Ok(Some(convert(id, note, state, modified)?))
}

fn read_part(reader: &mut impl Read, limit: u32) -> Result<Vec<u8>, RnpfError> {
    let mut len = [0u8; 4];
    reader.read_exact(&mut len)?;
    let len = u32::from_le_bytes(len);
    if len > limit {
        return Err(RnpfError::InvalidFile);
    }

    let mut bytes = vec![0u8; len as usize];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn convert(
    id: String,
    note: LegacyNote,
    state: LegacyState,
    modified: Option<u64>,
) -> Result<NoteData, RnpfError> {
    let mut meta = Meta::new(note.title);
    meta.tags = normalize_tags(note.tags);
    // The id from the file, so two readers converting the same file at once
    // (index and search) write the same note.
    if uuid::Uuid::parse_str(&id).is_ok() {
        meta.id = id;
    }
    if let Some(secs) = modified {
        meta.created_at = secs;
        meta.edited_at = secs;
    }

    // As format v2, then through the regular migrations, so new fields get
    // the same defaults as in any other old file.
    let pages = note
        .pages
        .iter()
        .map(|page| {
            let mut value = serde_json::to_value(page)?;
            if let Value::Object(fields) = &mut value {
                fields.insert("pattern".into(), Value::Null);
                // Pattern spacing at the 96 units per inch of that time.
                fields.insert("pattern_scale".into(), json!(24));
                fields.insert("background_color".into(), json!("#ffffff"));
                fields.insert("pattern_color".into(), json!("#dddddd"));
            }
            Ok(value)
        })
        .collect::<Result<Vec<_>, serde_json::Error>>()?;

    let mut content: Content =
        serde_json::from_value(migrate_content(json!({ "pages": pages }), 2)?)?;

    if content.pages.is_empty() {
        content = Content::new();
    }
    // The migration gives every page a Background layer, so a page that had
    // no layers is not empty any more: check for a drawing layer instead.
    for page in &mut content.pages {
        if !page.layers.iter().any(|l| matches!(l.kind, None | Some(LayerKind::Content))) {
            page.layers.push(Layer::default());
        }
    }

    let last_page = content.pages.len() as u32 - 1;
    let mut state = State {
        zoom: state.zoom,
        pan_x: state.pan_x,
        pan_y: state.pan_y,
        current_page: state.current_page.min(last_page),
        current_layer: state.current_layer,
        ..State::default()
    };
    migrate_state(&mut state, &content, 2);

    Ok(NoteData { meta, content, state })
}

/// `<name>.alpha3`, or `<name>.alpha3-2`, `-3`, ... if that is taken.
fn backup_path(path: &Path) -> PathBuf {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "note.rnpf".into());

    (1..)
        .map(|n| match n {
            1 => path.with_file_name(format!("{name}.alpha3")),
            n => path.with_file_name(format!("{name}.alpha3-{n}")),
        })
        .find(|p| !p.exists())
        .expect("an unused name")
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use flate2::{Compression, write::GzEncoder};

    use super::*;
    use crate::structs::data::Block;

    /// Writes a note the way alpha.3's `note_to_file` did.
    fn write_alpha3(path: &Path, id: &str, note: &LegacyNote, state: &LegacyState) {
        let file = File::create(path).unwrap();
        let mut gz = GzEncoder::new(file, Compression::default());
        gz.write_all(MAGIC).unwrap();
        gz.write_all(&[0x01, 0x00]).unwrap();
        for part in [
            id.as_bytes().to_vec(),
            rmp_serde::to_vec(note).unwrap(),
            rmp_serde::to_vec(state).unwrap(),
        ] {
            gz.write_all(&(part.len() as u32).to_le_bytes()).unwrap();
            gz.write_all(&part).unwrap();
        }
        gz.finish().unwrap();
    }

    fn sample() -> LegacyNote {
        LegacyNote {
            title: "Lecture 3".into(),
            tags: vec!["#maths".into(), "maths".into()],
            pages: vec![LegacyPage {
                layers: vec![LegacyLayer {
                    id: "l1".into(),
                    blocks: vec![LegacyBlock::Stroke(LegacyStroke {
                        id: "s1".into(),
                        points: vec![LegacyPoint { x: 1.0, y: 2.0, pressure: 0.5 }],
                        color: "#ff0000".into(),
                        thickness: 4.0,
                    })],
                    visible: true,
                    locked: false,
                    name: "Layer 1".into(),
                }],
                width: -1.0,
                height: -1.0,
                name: "Page 1".into(),
            }],
            created_at: 0,
            edited_at: 0,
        }
    }

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("legacy-test-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn upgrades_an_alpha3_note() {
        let dir = TempDir::new();
        let path = dir.0.join("lecture.rnpf");
        let id = uuid::Uuid::new_v4().to_string();
        let state = LegacyState { zoom: 2.0, pan_x: 10.0, pan_y: 20.0, current_page: 5, current_layer: 0 };
        write_alpha3(&path, &id, &sample(), &state);

        // Opening it as an archive converts it.
        let archive = Rnpf::new(&path).unwrap();
        let note = archive.build_data().unwrap();

        assert_eq!(note.meta.title, "Lecture 3");
        assert_eq!(note.meta.id, id);
        assert_eq!(note.meta.tags, vec!["maths".to_string()]);
        assert!(note.meta.created_at > 0, "from the file's modification time");

        let page = &note.content.pages[0];
        assert!(page.is_infinite());
        assert_eq!(page.layers[0].kind, Some(crate::structs::data::LayerKind::Pattern));
        let Block::Stroke(stroke) = &page.layers[1].blocks[0] else {
            panic!("expected a stroke");
        };
        assert_eq!(stroke.id, "s1");
        assert_eq!(stroke.color, "#ff0000");
        assert_eq!(stroke.opacity, 1.0);

        assert_eq!(note.state.zoom, 2.0);
        assert_eq!(note.state.current_page, 0, "clamped to the pages there are");

        assert!(dir.0.join("lecture.rnpf.alpha3").exists(), "original kept");
    }

    #[test]
    fn gives_empty_notes_a_page_and_layer() {
        let dir = TempDir::new();
        let path = dir.0.join("empty.rnpf");
        let mut note = sample();
        note.pages[0].layers.clear();
        let state = LegacyState { zoom: 1.0, pan_x: 0.0, pan_y: 0.0, current_page: 0, current_layer: 0 };
        write_alpha3(&path, "not-a-uuid", &note, &state);

        let data = read(&path).unwrap().unwrap();
        let layers = &data.content.pages[0].layers;
        assert_eq!(layers.len(), 2, "Background plus a layer to draw on");
        assert_eq!(layers[0].kind, Some(LayerKind::Pattern));
        assert_eq!(layers[1].kind, None);
        assert_eq!(data.state.current_layer, 1, "the drawing layer is selected");
        assert_ne!(data.meta.id, "not-a-uuid");

        note.pages.clear();
        write_alpha3(&path, "x", &note, &state);
        assert_eq!(read(&path).unwrap().unwrap().content.pages.len(), 1);
    }

    #[test]
    fn leaves_other_files_alone() {
        let dir = TempDir::new();
        let path = dir.0.join("junk.rnpf");
        std::fs::write(&path, b"definitely not a note").unwrap();

        assert!(!upgrade_in_place(&path).unwrap());
        assert!(Rnpf::new(&path).is_err());
        assert!(!dir.0.join("junk.rnpf.alpha3").exists());
    }

    #[test]
    fn numbers_backups() {
        let dir = TempDir::new();
        let path = dir.0.join("n.rnpf");
        std::fs::write(dir.0.join("n.rnpf.alpha3"), b"").unwrap();
        assert_eq!(backup_path(&path), dir.0.join("n.rnpf.alpha3-2"));
    }
}
