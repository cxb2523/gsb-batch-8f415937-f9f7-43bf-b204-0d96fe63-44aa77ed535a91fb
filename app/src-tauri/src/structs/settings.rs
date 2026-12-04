use serde::{Deserialize, Serialize};
use specta::Type;

/// Which edge of the editor the toolbar is docked to.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToolbarDock {
    #[default]
    Top,
    Bottom,
    Left,
    Right,
}

/// How strongly pen pressure changes the pen's stroke width.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PenPressure {
    /// Even width, whatever the pressure.
    Off,
    #[default]
    Light,
    Strong,
}

/// What the stylus's barrel (side) button does.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BarrelButton {
    /// Switches to the lasso, which stays until nothing is selected.
    #[default]
    Lasso,
    /// Erases while held; the tool comes back when the pen lifts.
    Eraser,
    /// Highlights while held, with the highlighter's own colour and width.
    Highlighter,
}

/// The tools a pen preset can switch to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Type, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PresetTool {
    Pen,
    Highlighter,
}

/// A saved pen: tool, colour and width, switched to with one tap.
#[derive(Clone, Debug, PartialEq, Type, Serialize, Deserialize)]
pub struct PenPreset {
    pub tool: PresetTool,
    pub color: String,
    pub size: f32,
}

#[derive(Clone, Debug, Type, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub sidebar_collapsed: bool,
    pub use_last_page_settings: bool,
    /// Swatches for the pen and text tools.
    pub colors: Vec<String>,
    /// Swatches for the highlighter, which has its own set (like OneNote).
    pub highlighter_colors: Vec<String>,
    pub shift_swaps_scroll_axes: bool,
    pub disable_tool_switch: bool,
    /// Save open notes automatically a moment after each change.
    pub autosave: bool,
    /// Use the operating system's title bar instead of merging the window
    /// controls into the tab bar (e.g. for tiling window managers).
    pub system_title_bar: bool,
    /// Where the editor toolbar sits; left-handed writers often prefer left.
    pub toolbar_dock: ToolbarDock,
    /// Presenter mode on a second display: full screen (true), or a normal
    /// window on that display (false). Without a second display the audience
    /// view is always a window, opened behind the editor.
    pub present_fullscreen: bool,
    /// Pressure response of the pen (not the highlighter, which stays even).
    pub pen_pressure: PenPressure,
    /// With a lasso selection, dragging anywhere moves it (a tap outside
    /// still deselects) and two fingers pinch/twist it instead of the view.
    pub transform_anywhere: bool,
    /// Saved pens shown in the toolbar, in order.
    pub pen_presets: Vec<PenPreset>,
    /// What the stylus's barrel button does (with stylus tool switching on).
    pub barrel_button: BarrelButton,
    /// Resting the pen at the end of a stroke turns it into the line,
    /// rectangle, triangle or ellipse it resembles.
    pub shape_snap: bool,
    /// Show light pages dark in the editor (ink adapted to match); exports,
    /// thumbnails and the presenter view keep the real colours.
    pub dark_pages: bool,
    /// Show the date and time a page was added in its top margin (also in
    /// exports, thumbnails and the presenter view).
    pub page_dates: bool,
    /// The Pages panel lists pages without thumbnails, for a quicker glance.
    pub compact_page_list: bool,
    /// On grid and dot paper, the ruler counts grid boxes and snaps onto the
    /// grid lines, so lines drawn along it lie on the grid.
    pub ruler_grid: bool,
    /// One finger draws with the current tool, as the pen does; two fingers
    /// still pan and zoom. For screens without a stylus. Toggled from the
    /// toolbar.
    pub touch_draw: bool,
    /// Open the "Save to library…" dialog automatically when opening a
    /// notebook from outside the notebooks folder.
    pub prompt_save_external: bool,
    /// Check for updates on start. `None` until the user has been asked
    /// (once, on the home page); off, the app never contacts the network by
    /// itself, and "Check for updates" in About still works.
    pub update_checks: Option<bool>,
    /// Place newly inserted images and PDF-as-images on a dedicated
    /// "Attachments" layer (below the Background pattern layer) instead of
    /// the currently active layer.
    pub attachments_own_layer: bool,
    /// Three customizable toolbar width presets for the pen tool.
    pub pen_size_presets: Vec<f32>,
    /// Three customizable toolbar width presets for the highlighter tool.
    pub highlighter_size_presets: Vec<f32>,
    /// Three customizable toolbar width presets for the shapes tool.
    pub shape_size_presets: Vec<f32>,
    /// Keep periodic backup versions of notes as they are saved.
    pub version_history: bool,
    /// How many days to keep earlier versions (`0` = keep forever, within the size budget).
    pub version_history_days: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            sidebar_collapsed: false,
            use_last_page_settings: true,
            colors: vec!["#000000".into(), "#f22e2e".into(), "#55ea41".into()],
            highlighter_colors: ["#ffe600", "#7ae25b", "#4cd6ff", "#ff6fb5", "#ff9f40"]
                .map(String::from)
                .to_vec(),
            shift_swaps_scroll_axes: true,
            disable_tool_switch: false,
            autosave: true,
            system_title_bar: false,
            toolbar_dock: ToolbarDock::Top,
            present_fullscreen: true,
            pen_pressure: PenPressure::Light,
            transform_anywhere: false,
            pen_presets: Vec::new(),
            barrel_button: BarrelButton::Lasso,
            shape_snap: true,
            dark_pages: false,
            page_dates: false,
            compact_page_list: false,
            ruler_grid: true,
            touch_draw: false,
            prompt_save_external: false,
            update_checks: None,
            attachments_own_layer: false,
            pen_size_presets: vec![2.0, 4.0, 8.0],
            highlighter_size_presets: vec![12.0, 20.0, 32.0],
            shape_size_presets: vec![2.0, 3.0, 6.0],
            version_history: true,
            version_history_days: 30,
        }
    }
}
