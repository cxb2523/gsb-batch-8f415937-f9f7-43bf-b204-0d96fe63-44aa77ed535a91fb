# RedNotes Plus roadmap

Where the app goes from "works in class" to a notes app you would pick over
OneNote, Notability or GoodNotes. Written Nov 2026. AGENTS.md keeps the record
of what is done and why; this file is the plan.

Sizes are rough: **S** an evening, **M** a few days, **L** a week or more.
Within a phase, items are in the suggested order. Items that only concern one
platform are tagged **[Windows]**, **[Linux]** or **[Android]**.

## Platforms

| Platform | Priority | Webview | Status |
| --- | --- | --- | --- |
| Windows | primary | WebView2 (Chromium) | daily use |
| Linux (X11 and Wayland) | primary | WebKitGTK | builds; title bar and presenter placement handled |
| Android tablets | next | Android System WebView (Chromium) | not started |
| Android phones | maybe | Android System WebView | not started |

Ground rules:

- **One codebase, no platform forks.** Platform code lives behind small seams:
  `#[cfg(...)]` in Rust, and in the frontend a `platform` module, not
  `userAgent` checks scattered through components.
- **Windows and Linux ship together.** A feature is done when it works on
  both. Windows-only APIs (handwriting recognition, the native pen drag) need
  either a Linux equivalent or a graceful fallback.
- **WebKitGTK is the odd one out.** Windows and Android both run Chromium, so
  most web-platform surprises show up on Linux first. Test pen input,
  performance and rendering there before calling something done.
- **Android assumes no plain file system.** Notes live in the app's storage;
  getting files in and out goes through the system file picker and share
  sheet.

---

## Platform track

This runs alongside the phases below rather than after them.

### Windows and Linux parity (with Phase 1)

- **CI for both** (M). GitHub Actions building Windows and Linux on every
  push, running `mise run check` and the tests, and producing installers:
  MSI/NSIS for Windows; AppImage, `.deb` and `.rpm` for Linux. Catches a
  Linux break the day it happens instead of the next time someone tries.
- **Pen input on WebKitGTK** [Linux] (M). Check pressure, the eraser end,
  barrel buttons and `getCoalescedEvents` (the controller already falls back
  to the single event) with a real tablet on X11 and on Wayland. Where
  WebKitGTK reports less than Chromium, document it in the app instead of
  failing silently.
- **Rendering performance on WebKitGTK** [Linux] (M). Canvas 2D on WebKitGTK
  can be much slower than on Chromium, depending on whether GPU acceleration
  is on. Profile a dense page (the "Lag" note) on Linux; this decides how
  early the WebGPU / off-main-thread work in Phase 7 is needed.
- **Window behaviour** [Linux] (S). Custom title bar dragging and resizing
  under GNOME, KDE and a tiling compositor; the pen window drag from Phase 1
  (on Wayland only the compositor may move a window, so use
  `start_dragging`, not cursor polling).
- **Desktop integration** [Linux] (S, done). `.rnpf` MIME type (`application/x-rednotes-plus`, `linux/rednotes-plus-mime.xml` installed via deb/rpm), `.desktop` category/MIME association in `tauri.conf.json`, `file://` URI decoding in `handle_args.rs` for "Open with", and single-instance handoff (`tauri-plugin-single-instance`).
- **Flatpak** [Linux] (M). One package for every distribution. The notebooks
  folder must then be reached through the file chooser portal or a granted
  folder.

### Android tablets (after Phase 3)

Tablets come first: they are what students write on, and the desktop layout
mostly fits.

- **Get it running** (M). `tauri android init`, a debug build on a real
  tablet, and the Rust parts that assume a desktop behind `cfg(desktop)`:
  window controls, the presenter window, drag and drop, single instance,
  opener.
- **Storage** [Android] (M). Notebooks in app storage; import and export
  through the system file picker and the share sheet ("Open with RedNotes"
  for `.rnpf` and PDF). Sync then has to work through a chosen folder or an
  app such as Nextcloud, not a path.
- **Lifecycle** [Android] (S). Android can kill a backgrounded app without
  warning: save on pause, not only 1.5 s after the last change, and restore
  open tabs on the next start.
- **Pen and touch** [Android] (M). Stylus pressure, the S Pen button, palm
  rejection while the pen hovers or touches, and two-finger gestures that
  must not fight the system's own edge gestures.
- **Tablet UI** (M). Bigger touch targets where needed, no window controls,
  the toolbar respecting display cutouts and the gesture bar, the on-screen
  keyboard not covering the text being typed.
- **Presenting** [Android] (L). An external display needs a native plugin
  (Android `Presentation` API), as already noted under presenter mode.
- **Release** (M). Signing, Play Store listing, and an F-Droid build to stay
  true to free and offline.

### Android phones (maybe, last)

A phone is a different app more than a smaller tablet: mostly reading,
quick notes and photos of the board.

- **Phone layout** (M). One panel at a time, a compact bottom toolbar, the
  page fitted to width with vertical scrolling (needs the vertical-scroll
  mode from Phase 3).
- **Capture** (M). Photograph the board or a handout straight onto a page,
  with perspective correction.
- **Read and find first** (S). Open quickly at the last page, search, and
  quick jot notes; full editing stays available but is not the focus.

---

## Releases

Alphas are tagged `v0.1.0-alpha.N` and become draft pre-releases on GitHub
(`release.yml`), whose notes start from GitHub's generator. Tag when `main`
holds something worth testing and the installers pass the smoke test below,
not by calendar; a file format change or a data-loss fix is a reason to tag
at once. From alpha.4 on, every build opens the files of every earlier
release.

Smoke test, on the installed builds (NSIS on Windows, AppImage on Linux),
not `mise run dev`: write with the pen for a while, let autosave run, quit
and reopen, import a PDF, export. On Linux, check pen pressure and the
eraser end on WebKitGTK.

`0.1.0` is the promise that the file format stays readable without breaks,
and that a whole lecture works on Windows and Linux without thinking about
the app.

### alpha.4 (done)

In order:

- **Import alpha.3 notes** (S, done). alpha.3 saved a gzip stream with a
  `REDNOTES` header, a version, the id and MessagePack `Note` / `State`
  (`common/src/io.rs` at `v0.1.0-alpha.3`), not the zip archive. A legacy
  reader in `common/src/io/` that recognises the header and converts to
  `NoteData`, so those files open (and save as `.rnpf` archives) instead of
  landing on the Problems page as "not a note".
- **Land the work in flight** (done): the ink cache (`perf/ink-cache`) and version
  history, which protects testers' notes while the app changes.
- **Settings in categories** (S, done). `settings/+layout.svelte` with the
  category list and one route per category (Editor, Saving, Window,
  Presenting, About); later Library and Ink. Ctrl+, and a QuickOpen entry
  per category, so settings are reachable from the editor.
- **Version and commit in the app** (S, done). `getVersion()` for the version, the
  commit from `git rev-parse --short HEAD` through a Vite `define`
  (`-dirty` with local changes). Shown in Settings → About with "Copy debug
  info" (version, commit, OS, webview version), and small in `ErrorPanel`.
- **Auto-updater** (M, done; first real update with alpha.4 → alpha.5). Only helps from the first build that ships it, hence
  now. `tauri-plugin-updater` with a free updater signing key (secrets
  `TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD`; losing it strands every
  install) and `latest.json` from tauri-action. GitHub's
  `releases/latest` skips pre-releases, so the endpoint is a fixed
  `updater` release the workflow overwrites; later an "Alpha updates"
  setting picks between two endpoints. NSIS and AppImage only: `.deb` /
  `.rpm` are updated by the package manager and hide the update UI. Checks
  on start, quietly fails offline, downloads only when the user agrees,
  never in the background or mid-lecture; "Check for updates" in About.
  A setting "Check for updates automatically" (in About; asked once on
  first start): off, the app never contacts the network by itself, and
  the button still checks on request. About says what a check sends: one
  request for `latest.json` on GitHub, no account or note data.
- **Rotate handle for the selection** (S, done). A knob below the frame
  turns the selection with one pen or mouse, through `transformBlock`,
  snapping to 15° steps near one; small selections got edge handles
  outside the frame. Text and images still stay upright (tech debt 2).
- **Version bump** (done) to `0.1.0-alpha.4` in `app/package.json`,
  `tauri.conf.json` and both `Cargo.toml`s, then tag.

### alpha.5 (done)

From alpha.4 field notes:

- **Tool cursor visibility** (S, done). Show the tool cursor reliably over the whole
  editor surface (even outside the document sheet, and not hidden behind
  content or invisible on matching colours / PDFs): dual-contrast ring on
  `ToolCursor`, `inkShown(inkColor)` for dark pages and held pen buttons,
  `z-30`, fixed `hide-cursor` for the text tool and `[data-ui="true"]`
  children, and layered base cursor rules in `app.css`.
- **Lasso stroke-edge hit-testing** (S, done). Account for stroke width
  (`thickness / 2`) in `"touch"` lasso selection (`polylineNearSegments` in
  `geometry.ts` / `blocks.ts`), including single-point dot strokes, instead
  of hitting only the centreline.
- **Clear selection on page switch** (S, done). Reset the lasso selection when
  changing pages (`lassoManager` watches `contentManager.page.id` and resets
  unless the selection's layers belong to the newly active page, preserving
  "Move to page" and undo/redo).
- **Page settings from Page Overview** (S, done). `overlayManager` now keeps a
  stack (`push` / `close` / `closeAll`), so opening Page setup from
  `PageOverview` (`Ctrl+G`) layers it above the overview and returns there on
  close; `PageSettings` also holds its page index during fade-out so it never
  flashes page 1.
- **Higher max stroke width** (S, done). Raised max widths in `tools/registry.ts`
  (pen & shapes 40 → 100, highlighter 80 → 200, eraser 120 → 200) and adjusted
  preset button dot scaling in `Toolbar.svelte`.
- **Pinned popup headers** (S, done). `Overlay.svelte` keeps the title and
  close button fixed at the top while only the body scrolls.
- **Better scrollbars** (S, done). Theme-matched rounded scrollbars in
  `app.css` and `color-scheme: dark` in `mocha.css` (WebView2/Chromium and
  WebKitGTK).
- **Rename layers** (S, done). Added a visible rename button, context menu
  ("Rename…"), full-row rename input with auto-select and Escape-cancel, and
  page-change reset in `EditorBar.svelte` (still undoable via `setLayerProps`).
- **Mirror selection horizontally and vertically** (S, done). `mirrorBlock` in
  `blocks.ts`, `mirrorSelection("x" | "y")` in `lassoManager`, and flip
  buttons in `LassoMenu.svelte` (one undo step; strokes and images mirror
  pixels/points and tilt, text mirrors position and tilt while staying readable).
- **Rotate text and images** (M, done). Stored `rotation` on `TextBlock` and
  `ImageBlock` plus `flip_x` / `flip_y` on `ImageBlock` (in `.rnpf` v9),
  updating bounds, rotated lasso hit-testing, `TextEditorOverlay`, canvas and
  SVG renderers, and crop anchoring.
- **Page rail drawing cooldown** (S, done). `PageRail.svelte` fades out and
  ignores pointer input while drawing and for 1.2 s afterwards so consecutive
  strokes near the edge do not accidentally switch pages.
- **Crop images and PDFs** (M, done). Non-destructive normalized `CropRect`
  on `ImageBlock.crop` and `Page.background_crop` (format v9, `crop.ts`), with
  an interactive stylus-friendly `CropDialog.svelte` reachable from `LassoMenu`
  for selected images (keeping visible pixels anchored on the page) and from
  `PageSettings` for imported PDF page backgrounds (adjusting page size and
  keeping annotations aligned). Rendered in the editor (`Paper.svelte`,
  `draw.ts`), thumbnails, presenter view and SVG/PNG/PDF exports.
- **Page pattern as a movable "Background" layer** (M–L, done). Added
  `Layer.kind` (`content` / `pattern` / `pdf`, format v9 migration `v8_to_v9`)
  so both the page ruling ("Background") and imported PDF pages ("PDF") appear
  as movable, hideable, renameable entries in the Layers panel (`EditorBar.svelte`)
  and render in exact layer z-order across the editor, exports, thumbnails and
  presenter view. Added the "Put attachments on their own layer" setting
  (`attachments_own_layer` in Settings → Editing) so inserted images and
  PDF-as-images land on a dedicated "Attachments" layer below Background.

### alpha.6 (done)

From alpha.5 classroom notes and polish picks (in suggested order):

- **Fix scaling strokes preview** (S, done). Investigate and fix the occasional weird
  stretched image while dragging lasso scale handles (`selectionTransform` in
  `edit/[id]/+page.svelte` and the selection canvas preview; disappears on
  release): blits the cached selection bitmap directly on `selectionCtx` with a
  device-pixel Canvas 2D transform (`InkCache.blit` / `paintSelectionPreview`)
  instead of CSS-scaling the full-viewport `<canvas>`.
- **Highlighter multiply blend** (S, done). Highlighter strokes blend with
  multiply on light paper (`screen` on dark paper), so ink underneath on the
  same layer stays crisp. As in the editor, where each layer is a canvas of
  its own, they blend only within their layer: thumbnails, the presenter,
  SVG (`isolation: isolate`) and vector PDF (transparency groups) draw such a
  layer apart first (`drawLayer`). Blending with a PDF page or other layers
  would need the editor's layer stack reworked first.
- **Reorder colours and pen presets** (S, done). Hold (pen, finger) or drag
  (mouse) a swatch or pen preset to move it (`holdReorder.svelte.ts`); a hold
  released in place or a right-click edits the swatch or opens the preset's
  remove menu. The pen's press-and-hold right-click on Windows counts as a
  hold, and pen/finger drags scroll the strip by hand.
- **Customize stroke width presets** (S, done). Made the three toolbar width presets
  customizable separately for pen, highlighter and shapes (`pen_size_presets`,
  `highlighter_size_presets`, `shape_size_presets` in `Settings`), via both the
  custom size popover and right-click/long-press on any preset dot, with a reset
  option and keeping the custom slider button at the end.
- **Jot Notes revamp: checkboxes, due dates and page references** (S–M, done).
  Upgraded `jotNotes` in `data.json` from plain strings to structured `JotNote`
  entries (with automatic migration from legacy strings):
  - *Checkboxes* on by default, with strikethrough on completed items and a
    "Clear completed" button.
  - *Optional date* per jot (e.g. a due date), picked using `DatePicker.svelte`.
  - *Page references*: opt-in (off by default) via a button and `Alt+L` in
    `JotDown` when triggered from the editor, and attachable from the dashboard;
    clicking jumps straight to that notebook and `page_id`. One-way jump (never
    stored in `.rnpf`), with a non-persisted indicator in `ViewControls` when
    the current page has open jots pointing to it so they can be checked off on
    the spot.
- **Vector PDF export** (M, done). From Phase 6: replaced raster-JPEG PDF export
  with vector paths, fills, ExtGState transparency/multiply blend modes, ruling
  and selectable text (`vectorPdf.ts` / `pdfWriter.ts`), with automatic
  high-res raster fallback for non-WinAnsi Unicode text blocks.
- **Embed `.rnpf` file data in exports** (M, done). Opt-in toggle (off by default)
  in Export for **PDF** (`/EmbeddedFiles`), **PNG** (private ancillary `rnPf` chunk)
  and **SVG** (`<metadata id="rednotes-rnpf">`); JPG left out for now. Embeds a
  trimmed `.rnpf` containing only what was exported (`pack_note_bytes`), and
  dropping or inserting an exported file with embedded data offers to open it
  as an editable notebook (`open_embedded_note`).
- **Several windows — Notes side by side, step 1** (M, done). From Phase 5:
  `WindowRegistry` (`windows.rs`) tracks open files per window and last-focused
  window; tab context menu ("Move to new window", "Duplicate in new window"),
  tab drag-out tear-off, and `Ctrl+Shift+N` open extra windows while focusing
  existing owners instead of opening unlinked duplicates. **"Duplicate in new
  window"** opens a synced linked window for the same notebook (independent
  page/zoom/pan, shared `AssetStore` session, live sync through the owner
  window as block-level diffs (`layerDiff.ts`), undo per window, and
  automatic owner promotion if the owner closes).
- **Presenter extras** (S each, done). From Phase 5: page-only laser trails
  (sheet-clipped and cleared on page switch), spotlight overlay around the
  laser tip, and a pauseable/resettable timer in `PresenterBar`.

### alpha.7 (in progress)

- **Fix linked-window save error** (done). `linkedNotes.svelte.ts` wrote an ISO
  timestamp into `meta.edited_at` instead of Unix seconds, causing `save_note`
  to fail deserializing `Meta.edited_at` (`u64` via `DisplayFromStr`).
- **Notification center & restyled popups** (S, done). Restyled `Popups.svelte`
  cards (hover-pause, click opens Notification Center, action buttons such as
  "Reveal in folder" for exports and shared copies) backed by a 50-item
  `popupManager` history separating permanent alerts (errors/warnings, unread
  badge) from temporary toasts.
- **Updater changelog** (S, done). `updater.yml` copies the published GitHub
  release body into `latest.json`'s `notes`, rendered cleanly in Settings →
  About (`releaseNotes.ts`).
- **Version history settings** (S, done). Enable/disable toggle and retention
  period (7 / 30 / 90 days, 1 year, Forever) in Settings → Saving.
- **Linux desktop integration** (S, done). `.rnpf` MIME type XML, `.desktop`
  metadata, and `file://` URI decoding in `handle_args.rs`.
- **Command registry unification** (M, done — Plugins Step 1). Replaced the
  split `keydown` listeners (`AppShell.svelte` ×2, `editor/shortcuts.svelte.ts`)
  and duplicated `QuickOpen.svelte` command list with a single `commandRegistry`
  (`lib/commands/`).
- **Jot notes popover blur fix** (done). Moved the page jots popover in
  `ViewControls.svelte` outside the parent `backdrop-blur-md` bar so blur
  renders cleanly.

### Eventually

- **Update policy for managed machines** (S). For schools and companies
  that must guarantee the app never checks for updates, whatever the user
  sets: a registry policy on Windows
  (`HKLM\Software\Policies\RedNotes Plus\DisableUpdates = 1`, deployable
  by Group Policy or Intune), `/etc/rednotes-plus/policy.json` with
  `{"disable_updates": true}` on Linux, and `REDNOTES_DISABLE_UPDATES=1`
  on both. Checked in Rust: with a policy the updater plugin is not
  registered at all, so nothing in the webview can reach the server; the
  setting shows "Updates are managed by your administrator".
- **Code signing** for the Windows installer, so SmartScreen stops
  warning (SignPath Foundation, Certum Open Source or Azure Trusted
  Signing; check prices and eligibility then). Independent of the updater
  key.

---

## Phase 1 — Feel and reliability (done, Nov 2026)

Nothing here was a new feature: it made the app feel solid during a lecture
and removed causes of lag that later features would have inherited.

- **Eraser**: worked outside the note's reactive state and commits on lift;
  cut pieces keep their drawn shape (`Stroke.smoothed`); whole-stroke mode.
- **Async backend commands**: file I/O no longer freezes the window; a
  notebook card shows a spinner while its note opens.
- **Lasso**: selection drawn on its own canvas and dragged with a CSS
  transform; dropping is linear, not quadratic; a barrel-button lasso ends
  whenever the selection does; the page fades evenly (PDF pages included).
- **Pen and touch window drag**: on Windows the tab bar's drag regions are
  `app-region: drag`, so Windows moves the window itself (any input, with
  Snap). Following the cursor from Rust did not work: pen and touch do not
  move it. On Linux, a frontend drag moves the window (X11 only).
- **Workspace across restarts**: tool, per-tool colour and size, eraser mode,
  zoom lock (`editor/state/workspace.ts`, per device in localStorage).
- **Laser trail**: strokes stay while you keep pointing and fade together.
- **`Slider`**: pen-friendly range control (whole track is a target, slower
  when the pen moves away from it), used by tool size, line spacing and the
  colour picker.
- **Housekeeping**: `runes.test.ts` on Windows; async listeners in `AppShell`
  that threw on hot reload or were never removed (`util/listeners.ts`).

Still to confirm with a real pen: the barrel-button lasso and the window
drag (checked with the mouse: Windows handles the press, the page gets none).

## Phase 2 — Ink quality

The core of a handwriting app. Done well, people notice even if they cannot
say why.

- **Smoother ink** (done, first step). Measured on real handwriting: points
  are dense, but WebView2 rounds pen positions to whole device pixels, so
  curves arrive as a staircase (median turn of 18° per point). Fixed by
  `denoise` (Gaussian along the stroke, about one grid step, the grid read
  from each stroke) at render time, plus perfect-freehand's `smoothing` at
  its default 0.5. A spline would have kept the staircase. If more is
  needed later: sub-pixel pen input (Windows pointer API), or an own
  outliner (`asStrokePoints` / `strokeToPath` show where it would plug in).
- **Pressure** (done). `pen_pressure` setting (off / light / strong) with a
  preview; each stroke stores its `thinning`, so old ink keeps its look.
- **Fractional stroke widths** (done). The pen slider steps by 0.5.
- **Rotating text and images** (M, done). Stored `rotation` on `TextBlock` and
  `ImageBlock` (and `flip_x` / `flip_y` on `ImageBlock`) in format v9, with
  rotated bounds, lasso hit-testing, rotated `TextEditorOverlay` editing, and
  canvas + SVG rendering; works with both the rotate handle and two-finger twist.
- **Scale, rotate and restyle selections** (M). Done: the width control in the selection menu (absolute for a
  common width, a percentage for mixed widths, one undo step per drag;
  `lassoManager.scaleWidth`), and corner handles that scale proportionally
  around the opposite corner, ink width and font size included, so images
  can be resized (`scaleBlock`; previewed with a CSS transform). A toggle
  in the menu keeps line widths when scaling. The setting "Move selections
  from anywhere" (Concepts-style): drag anywhere to move, a tap outside
  deselects, two fingers move, scale and rotate (`transformBlock`, one undo
  step per touch sequence).
- **Arrange within a layer** (done). "Arrange" in the selection menu: to
  front, forward, backward, to back (`arrange.ts`, one undo step).
- **Lasso modes** (done). Select what the loop touches or only what it
  contains (toolbar, remembered), e.g. text over an image without it. A
  rotation lock for two-finger gestures sits in the selection menu.
- **Fix selection sometimes not selecting** (done). Known gaps to audit and fix
  across both the canvas lasso and the page overview:
  - *Text and image blocks in `"touch"` mode* (`blocks.ts`): `blockInPolygon`
    currently checks only the four corners and centre; a loop crossing an edge
    or interior of a wide text box or large image misses it unless edge
    intersections and lasso-inside-box are checked too.
  - *Dragging a new lasso while something is selected* (`lassoManager`): with
    `transform_anywhere` off, pressing outside calls `reset()` without starting
    a new loop, so the drag draws nothing until you lift and drag a second
    time.
  - *Short/fast loops and repeated tiny strokes*: `canvasController` skips
    `getCoalescedEvents()` for the lasso, so a quick loop can land with fewer
    than 3 points (`lasso.ts`) and silently drop; `withoutCoveredCopies`
    (`copies.ts`) can also hide identical small strokes (dots, dashes, ticks)
    that sit within 24 units of each other.
  - *Page overview multi-select with a mouse* (`PageOverview.svelte`): in
    select mode, `startDrag` captures the pointer on `pointerdown` and turns
    a 6 px slip into a drag that suppresses the click, making quick clicks fail
    to toggle selection.
- **Pen presets** (done). Saved pen or highlighter with colour and width,
  in Settings (same in every notebook); a tap switches, the bookmark button
  saves the current pen, hold or right-click removes (`presets.ts`).
- **Straight lines and shapes** (shapes done). Rest the pen at the end of a
  stroke and it snaps to a line (level/45° when close; its end then follows
  the pen), rectangle, other quadrilateral, triangle, circle or ellipse
  (`shapes.ts`, `shape_snap` setting). Stored as ordinary strokes drawn as
  they are (`smoothed`), so the file format is unchanged. A ruler (toolbar
  toggle; `ruler.ts`, `rulerManager`): one finger moves it, two turn it
  (snaps to 45°), a mouse drags it and the wheel turns it; a pen stroke
  starting on or next to it runs along the nearer edge. View state, not
  saved. Arrows left out for now (tended to misfire on handwriting in OneNote).
- **Shape fills** (done). Background fill for closed shapes (rectangles,
  ellipses, triangles — both from the shape tool and hold-to-snap). Store as
  optional `fill` and `fill_opacity` on `Stroke` (bump format to v7 so older
  builds do not drop fills on save) rather than introducing a separate
  `Block::Shape` variant: existing move, scale, rotate, arrange, clipboard and
  SVG export paths all work unchanged. Render the closed point path behind the
  outline in `draw.ts` and `render/svg.ts`, adapted for dark paper
  (`inkColor.ts`). In the shape options bar and `LassoMenu`, offer none,
  semi-transparent tint (default when enabled, e.g. 15–20% of stroke colour
  for callouts and Venn diagrams), or a custom fill colour and opacity.
  Partial-erasing a filled stroke drops its fill (open pieces must not
  re-fill); stroke-eraser removes it whole; `"touch"` lasso should hit a
  filled shape's interior too.
- **Hold-to-switch tools** (done). Settings choose what the barrel button
  does: lasso (default, stays until nothing is selected), or eraser or
  highlighter only while held (`penButtons.ts`). Still open: a long-press
  radial menu at the pen tip.
- **Dark paper done properly** (done). Ink that is hard to read on dark
  paper is drawn with its lightness flipped (OKLab, hue kept), everywhere
  including export; stored colours never change (`inkColor.ts`). "Dark
  pages" (setting, moon button by the zoom) shows light pages dark in the
  editor only, PDF backgrounds inverted; exports, thumbnails and the
  presenter view keep the real colours.
- **Right-size scanned PDFs** (done). Scanners often store the page size
  as pixels at 72 dpi, so a 300 dpi A4 scan imported 4.2× too large.
  `import/pdfScale.ts` detects it (known paper shape × common scan dpi; A4
  and 300 dpi tried first, since A4 at 300 and A6 at 600 have the same
  pixels) and the import dialog then offers real size (preselected), the
  note's page width, as stored, or a percentage. Scans render at their own
  pixel count, which also makes them much smaller in the file.

## Phase 3 — Pages and organisation (done, Nov 2026)

- **Page scale** (done). You suggested doubling the default page scale. The
  numbers in a file are not the problem; what feels wrong is how big pen
  widths and imported PDFs come out at normal zoom. Rather than changing what
  a unit means (which would break existing files), set the default zoom, pen
  presets and the PDF import resolution so a fitted A4 page writes like
  paper. Check the "stroke width 2 seems huge on PDF imports" case against
  this.
  Checked on a real lecture note (Nov 2026): its PDF page was a cropped
  book scan stored at 2074 x 3045 pt (732 x 1074 mm), not a standard paper
  size, so ink needed widths of 40-50. The PDF import now flags such pages
  and preselects "A4 width" (factor 0.29, so 50 becomes about 14). Notes
  imported before that: "Scale page and content" in Page setup (`resizePage.ts`)
  scales a page, its background, ink widths, text, ruling and export regions
  together, to A4/A5/Letter width or a percentage, optionally all pages of
  the same size, one undo step; default zoom and pen presets are tuned.
- **Move a selection to another page** (done), and **merge pages** (done).
  "Move to page" in the selection menu: previous, next, a new page after
  this one, or any page by number. Same position, same layer (by position
  in the list; locked/hidden ones skipped), nudged onto a smaller sheet; one
  undo step, and the target page opens with the blocks still selected
  (`movePage.ts`). Merging: "Merge" for several selected pages in the
  page overview, or "Merge with next page" in a page's menu; everything
  goes onto the first page at the same positions, a merged page's PDF
  background becomes an image underneath, one undo step.
- **Copy and move pages between notebooks** (done). Copy / Cut / Paste in
  the page overview (selection bar, page menus, "Paste N pages" in the
  header). `pageClipboard` keeps page snapshots plus an asset session of
  its own (`copy_assets` copies attachments between sessions), so a paste
  works after the source note is closed and the next save writes the
  attachments into the target note. A lasso selection works the same way
  (done): Copy / Cut in the selection menu or Ctrl+C / Ctrl+X, paste with
  Ctrl+V or the toolbar's paste button, also into another note
  (`blockClipboard.svelte.ts`).
- **Drag and drop attachments** (done). Images and PDFs dropped from the
  file manager: images land where they are dropped (several fan out),
  PDFs open the import dialog, notes still open; the overlay says which.
  `handle_drag_drop.rs` copies the files into a temporary asset session
  and emits `DroppedFiles`; `import/drop.ts` reads them by URL and uses
  the toolbar's insert paths. Still open: drops from a web browser, which
  carry no file path (HTML5 drag data, swallowed by Tauri's native
  handler). Tried and reverted (Nov 2026): `dragDropEnabled: false` plus
  HTML5 handlers. It turns the native handler off entirely, so file drops
  then depend on the webview (no paths on Windows; drops stopped working on
  Linux), and `soup3` 0.5's `MessageHeaders::content_type()` double-frees.
  A retry should keep the native handler for files.
- **Date and time on pages** (done). `Page.created_at` (optional, ms; no
  format bump needed) is set on new, imported and duplicated pages; moved
  and pasted pages keep theirs. The `page_dates` setting writes it in the
  top right margin, also in exports, thumbnails and the presenter view
  (`pageDate.ts`); the page overview always lists it. Any page's date can
  be edited, stamped to now, or cleared in Page setup (undoable).
- **Templates** (done). Paper patterns now: blank, ruled, grid, dots, ruled
  with a red margin, Cornell (cue column and summary line), isometric, staff
  and weekly planner (portrait 2×4 / landscape 4×2 day grid with line spacing).
  `lib/editor/paper.ts` describes each once (a repeating tile, guide lines and
  labels placed on the page) for the editor, canvas renders, SVG export and the
  Page setup previews. Format v8 (no data change; older builds report a newer
  file).
- **Vertical scroll mode** (done). Fixed pages scroll in a centred column per
  note (button by the page counter, `State.scroll`): only the current page is
  live; the others are rendered images (`ScrollPages.svelte`,
  `render/pageImages.ts`, a few kept), sharpened after a zoom settles.
  Scrolling past the middle of the view makes the next page current, and
  the view shifts by its offset so nothing moves (`scrollLayout.ts`); a pen
  landing on another page switches to it first, and ink stays on its page.
  For one endlessly growing page (OneNote style), pick **Endless** in Page
  setup (`width > 0, height = -1`, portrait or landscape width): fixed width,
  grows downward as you write with breathing room below the lowest content.
- **Outline and bookmarks** (done). Star a page (button by the page
  counter, the Pages panel or the overview's page menu; `Page.bookmarked`)
  and jump to it from "Bookmarks" at the top of the Pages panel. Sections
  are the outline.
- **Export selected pages** (done). Extend `ExportOptions.pages` (`export.ts`)
  beyond `"all" | "current"` to an explicit page selection, reachable from two
  places:
  - *In the Export UI* (`routes/export/[id]`): add a "Pick pages" mode where
    the right-hand thumbnail grid becomes directly interactive (tap to toggle
    pages, toggle whole sections, select all/none, plus a `"1-3, 7"` range
    field reusing `import/pageRanges.ts`) — cleaner than opening the editable
    `PageOverview` modal on top of Export.
  - *From Page Overview* (`PageOverview.svelte`): add "Export" to the
    multi-select bar (and "Export section…" to a section's menu), jumping
    straight to `/export/[id]` with those pages pre-selected.
- **Copy export to clipboard** (done; `arboard`, desktop only). Add a "Copy" action alongside "Export" on
  the export page for single-item exports (PNG bitmap; SVG as text/vector,
  ideally with a PNG fallback; disabled or clearly labelled for multi-page
  PDFs), plus a one-tap "Copy as image" action in `LassoMenu` for pasting a
  derivation or diagram straight into Discord, Word or Anki without creating a
  throwaway file. Write clipboard images through Rust (e.g.
  `tauri-plugin-clipboard-manager` or `arboard`) rather than relying only on
  the webview's `ClipboardItem`, which is unreliable on WebKitGTK / Wayland.
- **Save external `.rnpf` files to the library** (done). Notes opened from
  outside `<app_data_dir>/notebooks/` (Downloads, drag-and-drop, "Open with")
  never appear on the dashboard or in `Ctrl+K` search, and editing their
  folder in `NotebookSettings` is misleading today. Rust flags external
  paths in `OpenData`, the editor shows a dismissible banner (and a button
  in `NotebookSettings`) for **"Save to library…"**, and the optional
  `prompt_save_external` setting opens the dialog automatically on open.
  Always assigns a **fresh `meta.id`** when writing into `notebooks/` so an
  imported copy can never overwrite an existing note with the same id, leaves
  the original file untouched, switches the open tab to the library path, and
  refreshes `fsStore`.
- **Share `.rnpf` notebooks** (done). A "Share `.rnpf`…" dialog in
  `NotebookSettings` and the dashboard card menu that exports a clean copy for
  someone else (fresh `meta.id`, reset view `State` so it opens on page 1 at
  default zoom). Options: strip `folder` (on by default), strip `tags` (on by
  default), optionally strip timestamps (`Page.created_at` / `Meta` dates),
  bookmarks or export regions, and optionally share only selected pages
  (copying only their `used_assets`). Pairs naturally with the external-file
  library prompt on the receiving device.
- **Recent files: external files and cleanup** (done). Today `recentStore`
  (`fsStore.svelte.ts`) is not a persisted open history — it just sorts
  `notebooks/` by `edited_at` and takes the top 6, so external `.rnpf` files
  never appear, opening a note read-only does not bump it, and items cannot be
  removed. Switch to a persisted MRU list in `data.json` (like `jotNotes`,
  capped at ~20 entries and seeded from the top 6 on first run), updated
  whenever any `.rnpf` (library or external) is opened or saved. Resolve
  external entries via lightweight `index_file` header reads (showing a subtle
  "External" badge and a trimmed menu with `Save to library…` and `Remove from
  recent`, since `commands/library.rs` only edits files inside `notebooks/`);
  prune missing files cleanly. Add "Remove from recent" (card menu + hover `×`)
  and "Clear recent" in the section header — removing only drops the MRU entry
  and never deletes the notebook. `QuickOpen` picks this up automatically.
- **Pinned notebooks** (done). Pin active semester notebooks (library or external)
  to a "Pinned" section at the top of the Home dashboard (hidden when empty)
  and at the top of empty-query `Ctrl+K` Quick Open, with a pin toggle in
  `notebookMenu`, on card hover and in `NotebookSettings`. Store pinned
  references in `data.json` rather than `Meta` inside the `.rnpf` archive:
  toggling is instant, avoids rewriting large zip archives, never marks an open
  tab dirty, works for external files, and avoids leaking pin state when
  sharing.
- **Dashboard file browser revamp** (done). Upgraded `FileBrowser.svelte` into a
  tactile, pen-friendly organiser:
  - *Drag and drop* using pointer events (like `PageOverview.svelte`, not HTML5
    DnD, so pen/touch work reliably): select and drag notebooks (single or
    multi-selected via Select mode or Ctrl/Shift-click) onto subfolder cards,
    breadcrumb segments or the "Up" button (`moveNotebooks`), hover ~600 ms on a
    folder to spring-load into nested folders, and drag folders onto other
    folders or breadcrumbs (`renameFolder`).
  - *Optional folder-tree rail* on wide screens beside the grid so any notebook
    can be dropped straight onto any folder in the hierarchy.
  - *Sorting, views and creation*: deterministic sorting (last edited, name,
    created, and custom manual order stored per folder in `data.json` with
    drag-to-reorder between cards/rows), a grid/list toggle, and a "New
    notebook here" button that creates straight into the current folder.

## Phase 4 — Finding things

- **Quick open: Ctrl+K** (done). Ctrl+K / Ctrl+P or the search button in
  the tab bar: one fuzzy-matched list over the current note's pages and
  sections, open tabs, every notebook and commands (`lib/palette/`).
- **Tab shortcuts** (done). Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+1…9 (9 = last),
  Ctrl+W (asks about unsaved changes), Ctrl+Shift+T reopens the last closed
  notebook (`AppShell`, `util/notes.svelte.ts`).
- **Search across notes** (done), and **tags** (done): set them in the
  notebook settings or a notebook's "Tags…" menu (`TagInput.svelte`), shown
  on the cards, filtered by chips on the dashboard, matched by Ctrl+K. In the Ctrl+K
  palette ("In notes"): titles, folders, tags, page and section names,
  typed text and imported PDF text, every word, case and accents ignored.
  Each save writes a small `text` entry (`common::io::search`), which the
  backend reads per file and caches by modification time
  (`src-tauri/src/search.rs`); older files are read from their data once.
  PDF text is read at import (`Page.background_text`), so PDFs imported
  before this are only found by their page names until re-imported.
- **Searchable handwriting** (L). Recognise each page in the background and
  store the text in the file, so search works on every platform once a page
  has been recognised anywhere. The recogniser differs per platform, behind
  one Rust trait:
  - [Windows] the built-in offline recogniser (`Windows.UI.Input.Inking`).
  - [Android] ML Kit Digital Ink Recognition, on device after a one-time
    model download.
  - [Linux] no system recogniser exists. Either a bundled open model (e.g. an
    ONNX handwriting model run in Rust), or Linux shows text found elsewhere
    and does not recognise new pages itself. Decide after trying a model.
- **Links between notes** (M). Link a selection to another page or note;
  backlinks in the sidebar.

## Phase 5 — Classroom superpowers

Features the big apps charge for.

- **Audio recording synced to ink** (L). Record a lecture; each stroke stores
  its timestamp; tap a stroke to hear that moment, and replay the page being
  written. Notability's best feature.
- **Zoom writing box** (M). A magnified strip at the bottom of the screen that
  you write into, landing small on the page, with auto-advance to the next
  line.
- **Notes side by side** (M, then L). Lecture slides next to your notes,
  like GoodNotes on the iPad or OneNote on Windows. In two steps:
  1. **Several windows** (M, done). "Open in new window" in a tab's menu, or drag
     a tab out of the bar; Windows Snap or a tiling WM places them side by
     side. Cheaper than it sounds: each window runs its own copy of the
     frontend, so the singletons (`tabManager`, `canvasManager`, history)
     are per window already, and settings changes already reach every
     window (`settingsUpdate`). Needed: the backend tracks which window has
     which file open, so a note opens in one window only (opening it again
     focuses that window; two windows saving the same file would overwrite
     each other); files from Explorer or the command line open in the last
     focused window; quitting closes all windows after the unsaved-changes
     check in each.
  2. **Split view in one window** (L). Two editor panes in one window, then
     dragging a selection from one into the other. This needs per-pane view
     and editor state instead of the singletons, a larger refactor, so it
     comes after windows have shown what is used.
- **Study mode** (M). "Tape" over parts of a page that you tap to reveal, and
  flashcards made from selections.
- **Rich text support** (M–L). Inline formatting inside `TextBlock` (bold,
  italic, underline, colour runs, bullet/numbered lists, headings), replacing
  the plain `<textarea>` + `measureText` setup (tech debt 2) with a shared
  rich-text model rendered consistently on canvas, SVG and vector PDF exports.
- **LaTeX and handwriting-to-maths** (L). LaTeX blocks first; convert
  handwritten formulas later.
- **Presenter extras** (S each, done). Page-only laser trails, spotlight, a timer in
  `PresenterBar`.

## Phase 6 — Your notes everywhere

- **Folder sync that is safe** (L). Many people sync with OneDrive, Nextcloud
  or Synology Drive. Watch the notebooks folder for outside changes, reload
  open notes that changed on disk, and never overwrite: write a conflict copy,
  or merge stroke by stroke. Stroke-level history patches (tech debt 1) make
  merging feasible. Watching works differently per platform (the `notify`
  crate covers Windows and Linux); on Android, sync goes through a folder
  chosen in the system picker or through the sync app itself.
- **Version history and backups** (done). Earlier saves in the app's data
  folder (one per 10 minutes, thinned to hourly and daily, configurable
  retention defaulting to 30 days, a size budget per note); "Version history…"
  opens one as a copy or restores it. Settings → Saving lets users turn it off
  or change retention (`version_history`, `version_history_days`). Still open:
  versions that share attachments instead of copying them.
- **Vector PDF export** (M, done). Vector ink keeps files small and sharp and
  makes exports usable elsewhere (`vectorPdf.ts` / `pdfWriter.ts`).
- **Import from other apps** (L, research first). Realistic routes: PDFs
  exported from GoodNotes or Notability (already importable, but re-render
  their annotations as editable ink where the PDF has them as vector paths),
  and OneNote through the Microsoft Graph export. Native `.goodnotes` and
  `.one` files are undocumented; only attempt them after checking what open
  tools already parse. Format importers (`.xopp`, Markdown, ...) are
  file-handler plugins (Step 3 below). `.goodnotes` import is the first
  (`plugins/goodnotes/`, from a reverse-engineered format description):
  ink with pressure, highlighters, shapes, connectors, sticky notes, text,
  images, older RTF text boxes, and the paper or imported PDF page. Still
  open: stroke width calibration against GoodNotes, rotated shapes,
  arrowheads, and export back to `.goodnotes`.
- **Mobile builds**: see the platform track (Android tablets, then phones).
  iOS/iPadOS is not planned.

---

## Plugin system

Runtime-loaded plugins (no recompilation of the app), working across Windows,
Linux and Android. **Do not rewrite the app or turn core features into runtime
plugins**: the ink hot path, `.rnpf` I/O, `AssetStore`, tabs and undo/redo
stay compiled in. Instead, unify internal registries and expose a small,
versioned facade API.

- **Runtime and trust model** (M, done). Plugins live in
  `<data>/plugins/<id>/` as `manifest.json` + a single-file ESM `main.js`,
  scanned by `plugins.rs` and served read-only over `rnplugin://`, only
  while enabled; the `audience` window never loads them. Trust: full
  access, opt-in per plugin, confirmed in a consent window plugins cannot
  reach and bound to a hash of the code (see AGENTS.md "Plugins"); `--safe-mode` loads none.
  Still open: plugin-bundled `.wasm`, the Blob-URL fallback should
  WebKitGTK refuse custom-scheme modules, and plugin settings storage.
- **Step 1 — Unify internal registries** (M, done). Replaced
  the three split `keydown` listeners (`AppShell.svelte` ×2 and
  `editor/shortcuts.svelte.ts`) and the duplicated `QuickOpen.svelte` command
  list with a single `commandRegistry` (`lib/commands/`, `when: "global" | "editor" | "dashboard"`,
  typing & modal guards, disposable registration, free `Ctrl+K` entries).
  UI slots (`lib/slots/`): `sidebarItems` (the dashboard sidebar) and
  `toolbarItems` (the editor bar's action buttons), built-ins registered the
  same way plugins will. Modals stay out on purpose: Step 4 gives plugin
  modals a `mount()` contract, which a slot of Svelte components would not
  fit.
- **Step 2 — Versioned `PluginAPI` facade** (M). Never expose raw singletons
  (`tabManager`, `contentManager`, `canvasManager`): plugins read via
  `$state.snapshot`, mutate through `tabManager.transact`-wrapped methods that
  preserve the immutability rule and fresh UUIDs, store settings in a scoped
  `plugins/<id>/data.json` via Rust, and register everything through tracked
  disposables for clean unload/reload. Ship a types-only
  `@rednotes-plus/plugin-api` package re-exporting `NoteData`/`Page`/`Block`
  from `bindings.ts`.
- **Step 3 — Declarative file handlers** (M, import started). Done:
  `api.registerImporter` (extensions, label, `import(file)` returning an
  `ImportedNote`, `plugins/importTypes.ts`); the app stores attachments,
  renders PDF pages and opens the result as an unsaved tab. Dropped files
  that are neither notes, images nor PDFs go to the importers, and
  "Import…" sits in the sidebar and Quick Open. Still open from the plan
  below: open-dialog filters, "Open with"/CLI paths, export handlers.
  Original plan: plugins declare `fileHandlers`
  (extensions, labels) in `manifest.json`, so Rust knows every supported format
  before any JS runs: `open_notes_dialog` adds their filters,
  `handle_drag_drop.rs` stages dropped files into a temporary `AssetStore`
  session (like dropped PDFs) and emits `OpenForeignFile`, and `handle_args.rs`
  routes CLI/"Open with" paths the same way. First-class v1 contract is
  *import-to-notebook* (parse into `NoteData` + `api.assets.add` and open as a
  tab, so undo, autosave, search and export all work immediately); optional
  export handlers can follow later.
- **Step 4 — Two-tier UI extensions** (M). Never share the host's Svelte 5
  runtime with external plugins (minor Svelte upgrades would break them). Use:
  1. *Declarative descriptors* for host chrome: home sidebar items
     (`(dashboard)/+layout.svelte`, inheriting collapse and badges), editor
     toolbar buttons (`Toolbar.svelte`, inheriting docking, `w-11 h-11` stylus
     targets and text-focus preservation) and toasts (`popupManager`).
  2. *Framework-agnostic `mount(container, ctx) => cleanup`* for custom modals
     (`Overlay.svelte` + `<svelte:boundary>` + `data-ui="true"`) and custom
     dashboard views (`/plugin/[id]`), styled with the app's Catppuccin CSS
     custom properties so custom themes apply automatically.
- **Step 5 — Dogfood before locking v1** (S). Build 1–2 real external plugins
  (e.g. a `.xopp` or Markdown importer and a sidebar/toolbar utility) strictly
  through the public API to shake out gaps before freezing `apiVersion: 1`.

---

## Phase 7 — Under the hood

Do these when a feature needs them, not up front.

- **Load pages lazily** (L, tech debt 3). Keep only visible pages' blocks in
  the frontend; needed for very large notes.
- **Stroke-level history patches** (M, tech debt 1). Lighter undo; needed for
  sync merging.
- **Raw note state** (L). The note is deep `$state`, so every block and point
  is proxied. The eraser now avoids that during gestures. Making block arrays
  `$state.raw` and relying on the immutability rule everywhere would remove
  the cost for good.
- **Rendering off the main thread** (M). Thumbnails, previews and export
  (`toDataURL` showed up in the eraser profile) can render in a Web Worker
  with `OffscreenCanvas`. If the live canvas becomes the limit, WebGPU inside
  Tauri, as AGENTS.md already decided. Check support first: WebGPU and
  `OffscreenCanvas` arrive later in WebKitGTK than in Chromium, so Linux may
  need the Canvas 2D path to stay.
