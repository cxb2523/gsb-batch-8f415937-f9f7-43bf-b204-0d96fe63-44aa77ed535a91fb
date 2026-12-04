//! File format migrations.
//!
//! Each `.rnpf` archive carries a `version` file. On load, the raw JSON of the
//! `data` entry is upgraded one step at a time until it matches
//! [`CURRENT_VERSION`], and only then deserialized into the typed structs.
//! Working on `serde_json::Value` means old shapes never need to exist as Rust
//! types: a migration only has to know the JSON it rewrites.
//!
//! To add a version: bump `CURRENT_VERSION`, write `vN_to_vN+1`, and add it to
//! the `match` in [`migrate_content`].

use serde_json::{Map, Value, json};

use crate::io::archive::RnpfError;
use crate::structs::data::{Content, LayerKind, State};

pub const CURRENT_VERSION: u32 = 9;
/// The oldest version that can still be upgraded.
pub const OLDEST_SUPPORTED_VERSION: u32 = 2;

pub fn parse_version(raw: &str) -> Result<u32, RnpfError> {
    let version: u32 = raw.trim().parse().map_err(|_| RnpfError::InvalidVersion)?;

    match version {
        v if v > CURRENT_VERSION => Err(RnpfError::NewerVersion(v)),
        v if v < OLDEST_SUPPORTED_VERSION => Err(RnpfError::InvalidVersion),
        v => Ok(v),
    }
}

/// Upgrades the `data` entry (the note's `Content`) from `from` to the current version.
pub fn migrate_content(mut content: Value, from: u32) -> Result<Value, RnpfError> {
    let mut version = from;

    while version < CURRENT_VERSION {
        content = match version {
            2 => v2_to_v3(content)?,
            3 => v3_to_v4(content)?,
            4 => v4_to_v5(content)?,
            5 => v5_to_v6(content),
            6 => v6_to_v7(content),
            7 => v7_to_v8(content),
            8 => v8_to_v9(content),
            _ => return Err(RnpfError::InvalidVersion),
        };
        version += 1;
    }

    Ok(content)
}

/// Upgrades the `state` entry to match content migrated from `from`.
///
/// Before v9 a page's layers were all drawing layers. v9 put the PDF and
/// Background layers below them, so the stored `current_layer` now points
/// too low; this points it back at the drawing layer that was selected (the
/// n-th of the current page, or its last if there are fewer).
pub fn migrate_state(state: &mut State, content: &Content, from: u32) {
    if from >= 9 {
        return;
    }
    let Some(page) = content.pages.get(state.current_page as usize) else {
        return;
    };
    let drawing: Vec<usize> = page
        .layers
        .iter()
        .enumerate()
        .filter(|(_, l)| matches!(l.kind, None | Some(LayerKind::Content)))
        .map(|(i, _)| i)
        .collect();
    let i = drawing
        .get(state.current_layer as usize)
        .or(drawing.last());
    if let Some(&i) = i {
        state.current_layer = i as u32;
    }
}

/// v2 -> v3:
/// - Blocks switch from external tagging (`{"Stroke": {...}}`) to internal
///   tagging (`{"type": "Stroke", ...}`), so TypeScript gets a real union.
/// - Strokes gain `opacity` (1.0 = regular ink).
/// - Pages gain `background_asset` (none).
fn v2_to_v3(mut content: Value) -> Result<Value, RnpfError> {
    let pages = content
        .get_mut("pages")
        .and_then(Value::as_array_mut)
        .ok_or(RnpfError::InvalidFile)?;

    for page in pages {
        let page = page.as_object_mut().ok_or(RnpfError::InvalidFile)?;
        page.entry("background_asset").or_insert(Value::Null);

        let Some(layers) = page.get_mut("layers").and_then(Value::as_array_mut) else {
            continue;
        };

        for layer in layers {
            let Some(blocks) = layer.get_mut("blocks").and_then(Value::as_array_mut) else {
                continue;
            };

            for block in blocks.iter_mut() {
                *block = retag_block(block.take())?;
            }
        }
    }

    Ok(content)
}

/// v3 -> v4: pages gain `regions` (export regions, none yet).
fn v3_to_v4(mut content: Value) -> Result<Value, RnpfError> {
    let pages = content
        .get_mut("pages")
        .and_then(Value::as_array_mut)
        .ok_or(RnpfError::InvalidFile)?;

    for page in pages {
        page.as_object_mut()
            .ok_or(RnpfError::InvalidFile)?
            .entry("regions")
            .or_insert(json!([]));
    }

    Ok(content)
}

/// v4 -> v5: pages gain a unique `id`, and `section` (none).
fn v4_to_v5(mut content: Value) -> Result<Value, RnpfError> {
    let pages = content
        .get_mut("pages")
        .and_then(Value::as_array_mut)
        .ok_or(RnpfError::InvalidFile)?;

    for page in pages {
        let page = page.as_object_mut().ok_or(RnpfError::InvalidFile)?;
        page.entry("id")
            .or_insert_with(|| json!(uuid::Uuid::new_v4().to_string()));
        page.entry("section").or_insert(Value::Null);
    }

    Ok(content)
}

/// v5 -> v6: new paper patterns (`Isometric`, `Staff`, `Cornell`, `Margin`).
/// Nothing to rewrite: v5 data is valid v6. The bump only makes older
/// builds report a file from a newer version instead of failing on a
/// pattern they do not know. (Pages also gained the optional `created_at`
/// and `bookmarked`, which older builds simply ignore.)
fn v5_to_v6(content: Value) -> Value {
    content
}

/// v6 -> v7: strokes gain the optional `fill` and `fill_opacity` (filled
/// shapes). Nothing to rewrite: v6 data is valid v7. The bump keeps older
/// builds from opening a v7 file and dropping its fills on the next save.
fn v6_to_v7(content: Value) -> Value {
    content
}

/// v7 -> v8: weekly planner paper template (`BackgroundPattern::Weekly`).
/// Nothing to rewrite: v7 data is valid v8. The bump keeps older builds from
/// failing on a pattern they do not know.
fn v7_to_v8(content: Value) -> Value {
    content
}

/// v8 -> v9:
/// - Images gain optional `crop`, pages gain optional `background_crop`.
/// - Page patterns and imported PDF backgrounds become movable layers
///   (`kind: "pattern"` / `kind: "pdf"`) in `page.layers`, preserving the
///   earlier visual order: PDF at the bottom, then Background (pattern), then
///   content layers.
fn v8_to_v9(mut content: Value) -> Value {
    let Some(pages) = content.get_mut("pages").and_then(Value::as_array_mut) else {
        return content;
    };

    for page in pages {
        let Some(obj) = page.as_object_mut() else {
            continue;
        };
        let has_pdf = obj
            .get("background_asset")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.is_empty());
        let Some(layers) = obj.get_mut("layers").and_then(Value::as_array_mut) else {
            continue;
        };

        let has_pattern_layer = layers
            .iter()
            .any(|l| l.get("kind").and_then(Value::as_str) == Some("pattern"));
        let has_pdf_layer = layers
            .iter()
            .any(|l| l.get("kind").and_then(Value::as_str) == Some("pdf"));

        if !has_pattern_layer {
            layers.insert(
                0,
                json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "blocks": [],
                    "visible": true,
                    "locked": true,
                    "name": "Background",
                    "kind": "pattern"
                }),
            );
        }
        if has_pdf && !has_pdf_layer {
            layers.insert(
                0,
                json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "blocks": [],
                    "visible": true,
                    "locked": true,
                    "name": "PDF",
                    "kind": "pdf"
                }),
            );
        }
    }

    content
}

fn retag_block(block: Value) -> Result<Value, RnpfError> {
    let Value::Object(outer) = block else {
        return Err(RnpfError::InvalidFile);
    };

    // Externally tagged: exactly one key, the variant name.
    let mut entries = outer.into_iter();
    let (Some((tag, Value::Object(mut inner))), None) = (entries.next(), entries.next()) else {
        return Err(RnpfError::InvalidFile);
    };

    if tag == "Stroke" {
        inner.entry("opacity").or_insert(json!(1.0));
    }

    let mut tagged = Map::with_capacity(inner.len() + 1);
    tagged.insert("type".into(), Value::String(tag));
    tagged.extend(inner);

    Ok(Value::Object(tagged))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::structs::data::{Block, Content};

    #[test]
    fn parses_versions() {
        assert_eq!(parse_version("2").unwrap(), 2);
        assert_eq!(parse_version("3\n").unwrap(), 3);
        assert_eq!(parse_version("4").unwrap(), 4);
        assert_eq!(parse_version("5").unwrap(), 5);
        assert_eq!(parse_version("7").unwrap(), 7);
        assert_eq!(parse_version("8").unwrap(), 8);
        assert_eq!(parse_version("9").unwrap(), 9);
        assert!(parse_version("1").is_err());
        assert!(matches!(parse_version("99"), Err(RnpfError::NewerVersion(99))));
        assert!(parse_version("abc").is_err());
    }

    #[test]
    fn migrates_v2_strokes() {
        let v2 = json!({
            "pages": [{
                "layers": [{
                    "id": "l1",
                    "blocks": [{
                        "Stroke": {
                            "id": "s1",
                            "points": [{ "x": 1.0, "y": 2.0, "pressure": 0.5 }],
                            "color": "#000000",
                            "thickness": 6.0
                        }
                    }],
                    "visible": true,
                    "locked": false,
                    "name": "Layer 1"
                }],
                "width": -1.0,
                "height": -1.0,
                "pattern": null,
                "pattern_scale": 24,
                "background_color": "#ffffff",
                "pattern_color": "#dddddd",
                "name": "Page 1"
            }]
        });

        let migrated = migrate_content(v2, 2).unwrap();
        assert_eq!(migrated["pages"][0]["regions"], json!([]), "v2 goes through v3 -> v4");
        assert!(migrated["pages"][0]["id"].is_string(), "and v4 -> v5");
        assert_eq!(migrated["pages"][0]["section"], Value::Null);
        let content: Content = serde_json::from_value(migrated).unwrap();

        let page = &content.pages[0];
        assert!(page.is_infinite(), "old pages stay infinite");
        assert!(page.background_asset.is_none());

        assert_eq!(page.layers[0].kind, Some(crate::structs::data::LayerKind::Pattern));
        let Block::Stroke(s) = &page.layers[1].blocks[0] else {
            panic!("expected a stroke");
        };
        assert_eq!(s.id, "s1");
        assert_eq!(s.opacity, 1.0);
    }

    #[test]
    fn rejects_malformed_blocks() {
        let bad = json!({ "pages": [{ "layers": [{ "blocks": [{ "A": {}, "B": {} }] }] }] });
        assert!(migrate_content(bad, 2).is_err());
    }

    #[test]
    fn current_version_is_untouched() {
        let v = json!({ "pages": [] });
        assert_eq!(migrate_content(v.clone(), CURRENT_VERSION).unwrap(), v);
    }

    #[test]
    fn v5_files_open_unchanged() {
        let v5 = json!({ "pages": [{ "id": "p", "section": null, "pattern": "Lines" }] });
        assert_eq!(migrate_content(v5.clone(), 5).unwrap(), v5);
    }

    #[test]
    fn filled_strokes_round_trip() {
        let v7 = json!({ "pages": [{
            "id": "p", "section": null, "pattern": null, "pattern_scale": 24,
            "width": -1.0, "height": -1.0, "background_color": "#ffffff",
            "pattern_color": "#dddddd", "name": "Page 1", "regions": [],
            "layers": [{ "id": "l", "visible": true, "locked": false, "name": "L",
                "blocks": [{ "type": "Stroke", "id": "s", "points": [], "color": "#000000",
                    "thickness": 2.0, "opacity": 1.0, "fill": "#89b4fa", "fill_opacity": 0.2 }] }]
        }] });
        let content: Content = serde_json::from_value(migrate_content(v7, 7).unwrap()).unwrap();
        let Block::Stroke(s) = &content.pages[0].layers[1].blocks[0] else {
            panic!("expected a stroke");
        };
        assert_eq!(s.fill.as_deref(), Some("#89b4fa"));
        assert_eq!(s.fill_opacity, Some(0.2));
        let back = serde_json::to_value(s).unwrap();
        assert_eq!(back["fill"], "#89b4fa");
    }

    #[test]
    fn weekly_pattern_round_trips() {
        let v8 = json!({ "pages": [{
            "id": "p", "section": null, "pattern": "Weekly", "pattern_scale": 48,
            "width": 1587.0, "height": 2245.0, "background_color": "#ffffff",
            "pattern_color": "#dddddd", "name": "Page 1", "regions": [],
            "layers": []
        }] });
        let content: Content = serde_json::from_value(migrate_content(v8, 8).unwrap()).unwrap();
        assert!(matches!(
            content.pages[0].pattern,
            Some(crate::structs::data::BackgroundPattern::Weekly)
        ));
    }

    #[test]
    fn v8_to_v9_adds_pdf_and_pattern_layers() {
        let v8 = json!({ "pages": [{
            "id": "p", "section": null, "pattern": "Squares", "pattern_scale": 48,
            "width": 1587.0, "height": 2245.0, "background_color": "#ffffff",
            "pattern_color": "#dddddd", "name": "Page 1", "regions": [],
            "background_asset": "pdf-1",
            "layers": [{ "id": "l1", "visible": true, "locked": false, "name": "Layer 1", "blocks": [] }]
        }] });
        let content: Content = serde_json::from_value(migrate_content(v8, 8).unwrap()).unwrap();
        let layers = &content.pages[0].layers;
        assert_eq!(layers.len(), 3);
        assert_eq!(layers[0].kind, Some(crate::structs::data::LayerKind::Pdf));
        assert_eq!(layers[1].kind, Some(crate::structs::data::LayerKind::Pattern));
        assert_eq!(layers[2].kind, None);
    }

    #[test]
    fn v8_state_keeps_the_selected_layer() {
        let v8 = json!({ "pages": [{
            "id": "p", "section": null, "pattern": null, "pattern_scale": 48,
            "width": 1587.0, "height": 2245.0, "background_color": "#ffffff",
            "pattern_color": "#dddddd", "name": "Page 1", "regions": [],
            "background_asset": "pdf-1",
            "layers": [
                { "id": "l1", "visible": true, "locked": false, "name": "Layer 1", "blocks": [] },
                { "id": "l2", "visible": true, "locked": false, "name": "Layer 2", "blocks": [] }
            ]
        }] });
        let content: Content = serde_json::from_value(migrate_content(v8, 8).unwrap()).unwrap();
        let mut state = State { current_layer: 1, ..State::default() };
        migrate_state(&mut state, &content, 8);
        // PDF and Background now sit below "Layer 1" and "Layer 2".
        assert_eq!(content.pages[0].layers[state.current_layer as usize].id, "l2");

        let mut out_of_range = State { current_layer: 7, ..State::default() };
        migrate_state(&mut out_of_range, &content, 8);
        assert_eq!(out_of_range.current_layer, 3, "falls back to the top drawing layer");

        let mut current = State { current_layer: 1, ..State::default() };
        migrate_state(&mut current, &content, 9);
        assert_eq!(current.current_layer, 1, "v9 state is left alone");
    }

    #[test]
    fn crop_rects_round_trip() {
        let v9 = json!({ "pages": [{
            "id": "p", "section": null, "pattern": null, "pattern_scale": 48,
            "width": 1587.0, "height": 2245.0, "background_color": "#ffffff",
            "pattern_color": "#dddddd", "name": "Page 1", "regions": [],
            "background_asset": "pdf-1",
            "background_crop": { "x": 0.1, "y": 0.2, "width": 0.8, "height": 0.6 },
            "layers": [{
                "id": "l1", "visible": true, "locked": false, "name": "Layer 1",
                "blocks": [{
                    "type": "Image", "id": "im1", "asset": "a1",
                    "x": 10.0, "y": 20.0, "width": 100.0, "height": 80.0,
                    "crop": { "x": 0.25, "y": 0.0, "width": 0.5, "height": 1.0 },
                    "rotation": 0.5, "flip_x": true
                }, {
                    "type": "Text", "id": "t1", "x": 0.0, "y": 0.0, "width": 100.0,
                    "text": "hi", "font_size": 24.0, "color": "#000000", "rotation": -0.25
                }]
            }]
        }] });
        let content: Content = serde_json::from_value(migrate_content(v9, 9).unwrap()).unwrap();
        let crop = content.pages[0].background_crop.unwrap();
        assert!((crop.x - 0.1).abs() < 1e-6);
        let Block::Image(im) = &content.pages[0].layers[0].blocks[0] else {
            panic!("expected image");
        };
        assert!((im.crop.unwrap().width - 0.5).abs() < 1e-6);
        assert!((im.rotation.unwrap() - 0.5).abs() < 1e-6);
        assert_eq!(im.flip_x, Some(true));
        let Block::Text(t) = &content.pages[0].layers[0].blocks[1] else {
            panic!("expected text");
        };
        assert!((t.rotation.unwrap() + 0.25).abs() < 1e-6);
    }
}
