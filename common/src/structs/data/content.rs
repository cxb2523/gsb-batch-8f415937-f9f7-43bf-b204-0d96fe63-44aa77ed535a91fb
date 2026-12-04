use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Point {
    pub x: f32,
    pub y: f32,
    pub pressure: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Stroke {
    pub id: String,
    pub points: Vec<Point>,
    pub color: String,
    pub thickness: f32,
    /// 1.0 for ink; highlighters use a lower value.
    pub opacity: f32,
    /// The points are already the smoothed centre line, so they are drawn as
    /// they are instead of being smoothed again. Set on the pieces the eraser
    /// leaves: smoothing a piece afresh from its cut would bend it away from
    /// where the ink was. Absent for strokes as drawn. (An `Option` so that
    /// specta types it as optional; `Some(false)` means the same as `None`.)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub smoothed: Option<bool>,
    /// How much pen pressure changes the width (perfect-freehand's
    /// `thinning`, 0..1), as set when the stroke was drawn, so changing the
    /// setting later does not alter existing ink. Absent means 0: even width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thinning: Option<f32>,
    /// Colour filling a closed shape (rectangle, ellipse, triangle), drawn
    /// behind its outline. Absent: not filled. Only closed strokes get one;
    /// the eraser drops it from the pieces it leaves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<String>,
    /// Opacity of `fill` (0..1). Absent means 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill_opacity: Option<f32>,
}

/// A block of plain text, wrapped to `width`. `(x, y)` is the top-left corner.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TextBlock {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub text: String,
    pub font_size: f32,
    pub color: String,
    /// Clockwise rotation around the block's centre, in radians (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
}

/// Normalized crop rectangle (`0.0..=1.0` along each axis of the source image).
/// Absent means the full uncropped image.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq)]
pub struct CropRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

/// An image placed on the page. `asset` is an attachment id (`assets/<id>` in the archive).
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ImageBlock {
    pub id: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub asset: String,
    /// Non-destructive crop of the source image (normalized `0..1`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crop: Option<CropRect>,
    /// Clockwise rotation around the image's centre, in radians (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f32>,
    /// Horizontal mirror in local image space, before `rotation` (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flip_x: Option<bool>,
    /// Vertical mirror in local image space, before `rotation` (since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flip_y: Option<bool>,
}

/// Internally tagged so TypeScript sees a discriminated union:
/// `{ type: "Stroke", id, points, ... } | { type: "Text", ... } | ...`
/// Every variant carries its own `id`.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(tag = "type")]
pub enum Block {
    Stroke(Stroke),
    Text(TextBlock),
    Image(ImageBlock),
}

impl Block {
    pub fn id(&self) -> &str {
        match self {
            Block::Stroke(s) => &s.id,
            Block::Text(t) => &t.id,
            Block::Image(i) => &i.id,
        }
    }

    /// The asset this block references, if any.
    pub fn asset(&self) -> Option<&str> {
        match self {
            Block::Image(i) => Some(&i.asset),
            Block::Stroke(_) | Block::Text(_) => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum BackgroundPattern {
    Dots,
    Lines,
    Squares,
    /// Triangle grid for 3D sketches (since format v6).
    Isometric,
    /// Music staves: five lines a third of the spacing apart.
    Staff,
    /// Ruled, with a cue column on the left and a summary area at the bottom.
    Cornell,
    /// Ruled, with a red margin line on the left.
    Margin,
    /// Weekly planner: seven day boxes plus a notes box (since format v8).
    Weekly,
}

/// What a layer renders. Absent (`None`) means `Content`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum LayerKind {
    /// Regular drawing layer holding strokes, text and images.
    Content,
    /// Renders the page's ruling/pattern (`Page.pattern`, `pattern_scale`, `pattern_color`).
    Pattern,
    /// Renders the page's imported PDF background (`Page.background_asset`, `background_crop`).
    Pdf,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Layer {
    pub id: String,
    pub blocks: Vec<Block>,
    pub visible: bool,
    pub locked: bool,
    pub name: String,
    /// Kind of layer (absent = regular content layer; since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<LayerKind>,
}

impl Layer {
    pub fn new(name: String) -> Self {
        Self {
            name,
            ..Layer::default()
        }
    }

    pub fn pattern() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            blocks: Vec::new(),
            visible: true,
            locked: true,
            name: "Background".to_string(),
            kind: Some(LayerKind::Pattern),
        }
    }

    pub fn pdf() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            blocks: Vec::new(),
            visible: true,
            locked: true,
            name: "PDF".to_string(),
            kind: Some(LayerKind::Pdf),
        }
    }
}

impl Default for Layer {
    fn default() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            blocks: Vec::new(),
            visible: true,
            locked: false,
            name: "Layer 1".to_string(),
            kind: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum Orientation {
    Portrait,
    Landscape,
}

/// A rectangle on a page that is exported as one output page, e.g. "this part
/// of my infinite canvas as A4". `format` is a page format id ("a4", "letter",
/// "16:9", ...) whose ratio the rectangle keeps, or "free" for any ratio.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ExportRegion {
    pub id: String,
    pub name: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub format: String,
    pub orientation: Orientation,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Page {
    /// Unique within the note. Stable across edits, unlike the page object
    /// in the frontend, which is replaced on every structural change.
    pub id: String,
    pub layers: Vec<Layer>,
    pub width: f32,
    pub height: f32,
    pub pattern: Option<BackgroundPattern>,
    pub pattern_scale: u16,
    pub background_color: String,
    pub pattern_color: String,
    pub name: String,
    /// An image drawn under the page content, e.g. an imported PDF page.
    /// Attachment id (`assets/<id>` in the archive).
    pub background_asset: Option<String>,
    /// Export regions on this page, in export order.
    pub regions: Vec<ExportRegion>,
    /// The section the page belongs to. A section is a run of consecutive
    /// pages with the same section id; each of them carries the name, so a
    /// section change is a change of the `pages` array (and undoable like
    /// one). Pages before the first section have none.
    pub section: Option<PageSection>,
    /// When the page was added (ms since 1970, the time a lecture was
    /// written), shown on the page with the `page_dates` setting. Copies of
    /// a page get their own; pages moved or pasted keep it. Absent on pages
    /// from before it was recorded.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<f64>,
    /// Starred, to jump to it from the bookmarks list. Absent means not.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bookmarked: Option<bool>,
    /// The text of the imported PDF page in `background_asset`, read at
    /// import, so search finds it (the page itself is stored as an image).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_text: Option<String>,
    /// Non-destructive crop of `background_asset` (normalized `0..1`; since format v9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_crop: Option<CropRect>,
}

/// A named group of consecutive pages, e.g. one lecture or chapter.
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
pub struct PageSection {
    pub id: String,
    pub name: String,
}

/// A4 at 96 CSS pixels per inch (210 x 297 mm).
// 192 units per inch (see `pageFormats.ts`).
pub const A4_WIDTH: f32 = 1587.0;
pub const A4_HEIGHT: f32 = 2245.0;

impl Page {
    pub fn new(
        name: String,
        width: f32,
        height: f32,
        pattern: Option<BackgroundPattern>,
        pattern_scale: u16,
        pattern_color: String,
        background_color: String,
    ) -> Self {
        Self {
            id: new_id(),
            layers: Vec::new(),
            name,
            width,
            height,
            pattern,
            pattern_scale,
            pattern_color,
            background_color,
            background_asset: None,
            regions: Vec::new(),
            section: None,
            created_at: Some(now_ms()),
            bookmarked: None,
            background_text: None,
            background_crop: None,
        }
    }

    pub fn is_infinite(&self) -> bool {
        self.width < 0.0 || self.height < 0.0
    }
}

impl Default for Page {
    fn default() -> Self {
        Self {
            id: new_id(),
            layers: vec![Layer::pattern(), Layer::default()],
            name: "Page 1".to_string(),
            // A negative width or height means the page is infinite.
            width: A4_WIDTH,
            height: A4_HEIGHT,
            pattern: None,
            pattern_scale: 48,
            pattern_color: String::from("#dddddd"),
            background_color: String::from("#ffffff"),
            background_asset: None,
            regions: Vec::new(),
            section: None,
            created_at: Some(now_ms()),
            bookmarked: None,
            background_text: None,
            background_crop: None,
        }
    }
}

fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or_default()
}

fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct Content {
    pub pages: Vec<Page>,
}

impl Content {
    pub fn new() -> Self {
        Self {
            pages: vec![Page::default()],
        }
    }
}

impl Default for Content {
    fn default() -> Self {
        Self::new()
    }
}
