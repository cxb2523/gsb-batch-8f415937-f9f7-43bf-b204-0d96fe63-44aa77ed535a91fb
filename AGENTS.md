# RedNotes Plus

An SVG-based, stylus-first note-taking app built with Tauri 2 + Svelte 5 + Rust.
Primary targets are **Windows** and **Linux** (both must work; Windows is
the daily driver), then Android tablets, maybe phones (see `ROADMAP.md`). The
author uses it for taking notes in class.
Goal: a free, offline, no-subscription alternative to OneNote/Notability.

## Working here (AI assistants)

This file is the one instruction file for every coding assistant on this
repo. Codex and others read `AGENTS.md` directly, Gemini CLI through
`.gemini/settings.json` (`context.fileName`), and Claude Code through
`CLAUDE.md`, which only imports this file. Put nothing else in `CLAUDE.md`
and add no `GEMINI.md`: one file, so the assistants never disagree.

The UI style is in `STYLE.md`, imported here:

@./STYLE.md

### Keeping this file current

- **This file is the shared memory** for facts about the project. When a
  change adds or alters architecture, a convention, a file format detail or
  a decision, update the matching section here in the same commit, written
  as the current state (no change logs).
- **Follow `STYLE.md`** for every UI change (colours, sizes, buttons,
  chips, pen/touch interaction, wording). Copy the closest existing
  component before inventing a look, and add any new pattern to `STYLE.md`
  in the same change.

### How to work

1. **Understand first.** Read the files you will touch and the code that
   calls them. Look for an existing helper or component before writing a
   new one. Check APIs in the code or the generated bindings; do not guess.
2. **Small, reviewable changes.** The author writes much of the code and
   reviews yours: one concern per change, following the existing
   structure, no unrelated rewrites, renames or reformatting.
3. **Match the code around you**: names, file layout, short comments in
   plain prose that say why.
4. **Verify** before calling work done: `mise run check`, `cd app && bun
   test`, `cargo test` for Rust. After changing a Rust type or command,
   regenerate the bindings (`cd app && bun run bindings dev`). Add or
   update tests for pure logic (`*.test.ts` beside the file).
5. **Report honestly**: what changed, what ran and its result, and what
   could not be tested (pen input, several windows and the presenter
   usually need the running app).
6. **Ask only when blocked** on a decision that is the author's to make;
   otherwise take the conventional choice and say so.
7. **Commit only when asked.** Conventional Commits, one concern per
   commit, staged by file, with a body that says why for anything
   non-trivial. Never commit `bindings.ts`, logs or secrets; never skip
   hooks.

## Commands

Task runner is [mise](https://mise.jdx.dev). Package manager is **bun** (not npm).

```bash
mise run dev            # alias: d   -- start in dev mode (cd app && bun tauri dev)
mise run build          # alias: b   -- production build
mise run check          # alias: c   -- rust + frontend checks
mise run check-rust     # alias: crs -- cargo check + clippy, both crates
mise run check-frontend # alias: cfr -- svelte-check
cd app && bun test      # vitest
mise run bump alpha     # version in package.json, tauri.conf.json, both Cargo.toml, Cargo.lock
                        # (alpha|beta|rc|patch|minor|major or an exact x.y.z[-pre.N])
```

**Regenerating TypeScript bindings:** `app/src/lib/tauri/bindings.ts` is generated
by specta and kept out of git. Dev builds export it on every start; a
production build runs `prebuild`. Manually:

```bash
cd app && bun run bindings       # release profile, as `tauri build` compiles it
cd app && bun run bindings dev   # debug profile (CI, quick local runs)
```

Both run the `export_bindings` example (`app/scripts/bindings.ts`). The
release variant uses the same profile and `tauri/custom-protocol` feature as
`tauri build`, so the two share every compiled dependency; the old
`cargo test` export built the whole tree a second time in the debug profile.
Never hand-edit `bindings.ts`. Change the Rust type, then regenerate.

**Driving the running app** (Windows): start the dev build with WebView2
remote debugging, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9333" bun tauri dev`
(from `app/`), then speak the Chrome DevTools Protocol to the targets
listed at `http://127.0.0.1:9333/json`: `Runtime.evaluate` to click
buttons by `aria-label`, read state or call
`window.__TAURI_INTERNALS__.invoke(...)`, `Page.captureScreenshot`, and
`Input.dispatchMouseEvent` for real pointer drags. Notes:

- Every window is its own target (`/`, `/edit/<id>`, `/present`,
  `/plugin-consent`); pick by URL, not the first in the list.
- Screenshots are in device pixels; input coordinates are CSS pixels.
- `import()` of a module from CDP gives the app's own instance only with
  the exact URL the app loaded (see `performance.getEntriesByType("resource")`),
  e.g. `/src/lib/state/popupManager.svelte.ts`.
- Attaching replays earlier console messages, so old errors show again.
- Changing a Rust file, a capability or `tauri.conf.json` rebuilds and
  restarts the app; the first page load after a start may be blank while
  Vite bundles dependencies (reload).
- It works on the real library: use a new notebook and close it unedited.

**CI** (`.github/workflows/`): `ci.yml` runs clippy (`-D warnings`), the Rust
and frontend tests and svelte-check on Windows and Ubuntu for every push to
`main` and every PR. `release.yml` builds the installers on a `v*` tag and
attaches them to a draft release. Commits follow Conventional Commits.

## Architecture

Cargo workspace with two crates plus a SvelteKit 3 frontend:

- **`common/`** — the data model and file I/O. UI-independent on purpose; this is
  what makes a future renderer swap cheap.
- **`app/src-tauri/`** — Tauri commands, settings, window/lifecycle, drag-drop.
- **`app/src/`** — SvelteKit (static adapter) frontend. There is no
  `svelte.config.js`: the adapter and preprocessor are options of the
  `sveltekit()` plugin in `vite.config.ts`, and `tsconfig.json` extends the
  generated `$app/tsconfig`.

### Data model (`common/src/structs/data/`)

```
NoteData { meta, content, state }
  Meta    -> id, title, folder, tags, created_at, edited_at
  Content -> pages: Vec<Page>
    Page  -> id (unique, stable), section: Option<PageSection { id, name }>,
             layers, width, height, pattern, pattern_scale, colors, name,
             background_asset (imported PDF page),
             background_crop (optional CropRect of that PDF page),
             regions: Vec<ExportRegion> (export order; format id or "free"),
             created_at (optional, ms; shown with the `page_dates` setting)
             default is A4 (1587 x 2245 units, 192 units per inch,
             `UNITS_PER_INCH` in `pageFormats.ts`; before Nov 2026 it was 96);
             width/height of -1.0 means INFINITE
    Layer -> id, blocks, visible, locked, name,
             kind (optional: absent/"content" = drawing layer; "pattern" =
             the page's ruling, named "Background"; "pdf" = the page's PDF
             background. Both special layers hold no blocks, stay locked and
             are never active; see "Layers" below)
    Block -> #[serde(tag = "type")] enum { Stroke, Text, Image }
             TS: ({ type: "Stroke" } & Stroke) | ... -- every variant has `id`
    Stroke-> id, points (x, y, pressure), color, thickness, opacity,
             smoothed (optional: points are the drawn centre line, as left
             by the eraser; drawn without smoothing again, see `strokeToPath`),
             thinning (optional: pressure response it was drawn with, from
             the `pen_pressure` setting; absent = even width),
             fill / fill_opacity (optional: a closed shape's fill, drawn
             behind the outline along its points; see `editor/fills.ts`)
    Text  -> id, x, y, width, text, font_size, color,
             rotation (optional, radians clockwise around the box centre)
    Image -> id, x, y, width, height, asset,
             crop (optional CropRect), rotation (as Text),
             flip_x / flip_y (optional, mirrored in image space before rotation)
    CropRect -> x, y, width, height, normalised 0..1 over the source image;
             absent = uncropped (`editor/crop.ts`)
  State   -> zoom, pan_x, pan_y, current_page, current_layer,
             collapsed_sections  (persisted per note)
  attachments are not in NoteData: blocks/pages hold an asset id, and the
  bytes stay in the archive or the cache (see "Attachments" below)
```

### File format: `.rnpf`

A zip archive (`common/src/io/archive.rs`) containing `meta`, `data`, `state`,
`version`, `assets/index` + `assets/<id>` (raw attachment bytes), `text`
(what search reads, written on every save; absent in older files), and an
optional `preview` (PNG of the first page, rewritten on every save, read by the
file browser; absent in older files, which show an icon). Current
version is **9** (v5 added page ids and sections; v6 the paper patterns
Isometric, Staff, Cornell and Margin; v7 shape fills; v8 the Weekly planner
pattern; v6–v8 with no data change; v9 layer kinds, crops, and rotation and
flips of text and images: `v8_to_v9` puts a "PDF" layer (PDF pages only) and
a "Background" layer below each page's layers). `common/src/io/migrate.rs` upgrades older `data` JSON step by
step before deserializing; to change the format, bump `CURRENT_VERSION` and add
a `vN_to_vN+1`. `migrate_state` fixes `state` to match (v9 shifted
`current_layer`, which counts every layer). Notes from `v0.1.0-alpha.3` and earlier (a gzip stream
with a `REDNOTES` header and MessagePack, not a zip) are converted in place
the first time `Rnpf::new` meets one (`common/src/io/legacy.rs`), keeping the
original as `<name>.alpha3`.

### Attachments (`app/src-tauri/src/assets.rs`, `lib/editor/assets.ts`)

Images and PDF page renders never travel to the frontend as data and are
never all in memory. Each open tab has an **asset session** (`Tab.assets`,
from `OpenData.assets` or a fresh UUID for a new note). The webviews load an
attachment from `rnasset://localhost/<session>/<id>` (`http://rnasset.localhost/`
on Windows/Android; `sessionAssets()` builds it), which `AssetStore` answers
from the note's file, or from a cache file in `<app cache>/assets/<session>/`
for new attachments (`addAsset` sends one once, as a data URL) and for ones a
save dropped. Saves send no attachment data: `AssetStore::save` writes them
from the cache and copies the rest from the old file as raw zip entries
(`AssetSources`). An attachment used but found nowhere fails the save
(`MissingAsset`) instead of vanishing.

Pages copied between notes take their attachments along: the page
clipboard (`state/pageClipboard.svelte.ts`) copies them into a session of
its own, and pasting copies them into the target's (`copy_assets`).

Unused attachments leave the file at save time, never on delete, and the
session keeps a cache copy, so undo can restore a block whose asset was
"removed". Closing a tab deletes its cache; the cache is also emptied at
startup. Responses carry `Access-Control-Allow-Origin: *` and images load with
`crossOrigin = "anonymous"`, or canvases drawing them could not be exported.
SVG export embeds attachments as data URLs (`assetDataUrl`). The decoded
image cache (`render/images.ts`) keeps the 48 most recently used.

### Frontend state (`app/src/lib/state/`)

Singleton classes using Svelte 5 runes:

- `tabManager` — open tabs; each `Tab` owns its `NoteData` and a `HistoryManager`.
- `contentManager` — a **view onto the active tab's note** (`get #note() { return tabManager.note }`).
- `canvasManager` (`lib/editor/state/`) — tool, colour, per-tool sizes, view
  (pan/zoom, `fitPage`, `clampPan`) and painting the layer canvases.
- `historyManager` — per-tab undo/redo; gesture-scoped. Records before/after
  block arrays per layer, and before/after `pages` arrays for structural edits
  (add/delete/move page, page setup, layers). Capped at 100 entries. Each
  commit, undo and redo is reported (`onCommit`) as a `HistoryChange` of
  block-level diffs (`layerDiff.ts`), which linked windows send each other;
  undo applies its patch with `rebaseBlocks`, so edits another window made
  since survive.
- `lassoManager`, `textEditor`, `overlayManager`, `popupManager`,
  `settingsStore` (`updateSettings(patch)`), `fsStore`.

**Immutability rule:** blocks, pages and layer lists are never edited in place.
A change assigns a new object/array (a changed block gets a new id). History
diffs by identity, the renderer watches identity, and the geometry caches are
keyed by block id — all three rely on this.

### Rendering

One `<canvas>` per drawing layer, stacked over `Paper.svelte part="base"`
(paper colour, shadow, page date). The PDF and Background layers are
`Paper part="pdf"` / `part="pattern"` (SVG in content space) at their place
in the stack, so the ruling can sit above images or a PDF; a page without
those layers gets them from the base part. Every renderer follows the layer
order the same way (`render/page.ts`, `render/svg.ts`, the presenter):
`drawPaperBase`, then `drawPaperPdf` / `drawPaperPattern` where their layers
are. While a lasso selection is up, ink and the PDF fade (`dimmed`) but the
ruling does not. Painting is reactive: `canvasManager.watch()`
runs in one `$effect`, and any change schedules a single repaint through
`render/scheduler.ts` (one rAF loop, dirty flag). Blocks outside the viewport
are culled using cached bounds (`blocks.ts`). The in-progress stroke is an SVG
`<path>` overlay, committed on pointer-up. The lasso selection is drawn on its
own canvas above the layers (same `drawBlocks`), which a drag only moves with
a CSS transform; the frame and the lasso loop stay SVG. Gestures that change
many blocks (eraser, lasso drop) work outside the note's deep `$state` and
assign once at the end; per-move writes into it were the cause of their lag.

Hot paths never read blocks through the note's proxies (about 40 times
slower): `plainBlocks` / `plainBlock` (`editor/plain.svelte.ts`) keep plain
copies by block id, which painting, the lasso, the eraser and saves
(`snapshotNote`) use. Each layer canvas and the selection canvas copy a
bitmap of their ink (`render/inkCache.ts`, a CPU canvas: the GPU rasters
thousands of strokes 3-4 times slower) that covers the view plus a
margin: panning moves the picture instead of having the GPU draw every
stroke again (65-375 ms a frame on a 7000-stroke page). Appended strokes and
the eraser's area are drawn into it in place; during a zoom it is shown
scaled and drawn sharp once the zoom rests. Anything that changes how the
same blocks draw without a state change (an image or font loading) calls
`invalidateInk()`.

Ink: stored points are the input as recorded. At render time `denoise`
(`lib/editor/denoise.ts`) removes the device-pixel staircase WebView2 puts
into pen positions, then perfect-freehand outlines the stroke
(`lib/editor/svg.ts`; `centerLine` for the eraser goes through the same
steps, so cuts match the ink). A committed stroke's denoised line is cached
by stroke id (`drawnPoints`) and shared by the outline and a shape's fill in
every renderer (canvas, SVG export, vector PDF), so a stroke looks the same
everywhere and fill and edge cannot drift apart; `prunePaths` drops it
together with the Path2D caches.

`render/draw.ts` holds pure draw functions shared by the live canvas, page
thumbnails and export (`render/page.ts`), so what you see is what you export.
Block-type logic lives behind exhaustive switches in `lib/editor/blocks.ts`.

Input is handled in `lib/editor/canvasController.svelte.ts`: pointer events with
`getCoalescedEvents()` for pen, one-finger pan, two-finger pinch-zoom, two-/three-
finger tap for undo/redo, touch ignored while the pen is down, wheel zoom/pan.
With `touch_draw` (hand button in the toolbar) one finger uses the tool like
the pen; a second finger within `FINGER_JOIN_MS` cancels that stroke through
the tool's `cancel` handler and becomes a pan, pinch or tap, and a pen landing
cancels it too.
Tools are defined once in `lib/editor/tools/registry.ts`.

## Decisions made

### Stay on Tauri — do not rewrite in GPUI

Evaluated and rejected (Nov 2026). Reasons, in order of weight:

1. **GPUI has no stylus pressure API.** zed#63250 ("Report stylus pressure on the
   mouse events") has been open and unmerged since Aug 2026; zed#66706 (Wayland
   graphics tablet support) was closed unmerged. The only `pressure` in GPUI
   today is macOS force-touch trackpads. Pressure-sensitive pen input is this
   app's whole premise, and the webview provides it for free on every platform.
2. **Windows is GPUI's youngest backend** (DirectX 11, official around Oct 2025)
   and is generally ranked behind macOS and Linux — and Windows is the primary
   target here.
3. **No mobile story.** `gpui-mobile` is third-party at 0.1.0 and depends on Zed
   crates not published to crates.io. Tauri has first-party iOS/Android, and
   Android icons already exist in `app/src-tauri/icons/android/`.

If rendering performance ever becomes the wall, move **only the canvas** to
WebGPU inside Tauri and keep the Svelte shell. `common/` already isolates the
data model, so that is not a rewrite.

### Replace the radial toolbar with a conventional bar (done)

The radial menu (`lib/editor/Toolbar.svelte` + `PenToolbar.svelte`) is pinned to
`right-0 top-1/2`, which is exactly where a right-handed user's palm rests. It
also has nowhere to put a thickness slider, which is why stroke width and eraser
size currently have **no UI at all**.

The swap is low-risk: both files are self-contained, `<Toolbar />` is mounted in
exactly one place, `toRadian` is used nowhere else, and the toolbar renders
_outside_ the `use:canvasController` element, so there is no pointer-event
plumbing to redo. `ColorEditPopup` is a full-screen overlay and is unaffected.

Carry over when rewriting: tool selection, the swatch list from
`settingsStore.store.colors`, the add-colour button, and `ColorEditPopup`.
Replace the `ondblclick`-to-edit interaction (bad with a stylus) with long-press
or an explicit edit affordance. Add while in there: **thickness, eraser size,
and undo/redo buttons**.

Done: `Toolbar.svelte` + `ViewControls.svelte` (zoom, pages). The toolbar is a
main bar that never changes with the tool (so the tools do not jump) and a
tool options bar beside it (colours, sizes, modes). The toolbar docks
to any edge (`toolbar_dock` setting, drag the grip); it snaps rather than
floating freely on purpose. The tab bar doubles as the window title bar
(`decorations: false`, `data-tauri-drag-region`, `WindowControls.svelte`),
with a `system_title_bar` setting to bring back the OS bar. On Windows the
drag regions are also `app-region: drag` (app.css; wry enables WebView2's
non-client regions), so Windows drags the window for mouse, pen and touch;
Tauri's script-driven `start_dragging` only works with a mouse there. On
Linux, `penWindowDrag.ts` moves the window for pen and touch.
Do not maintain both shapes. If a radial menu returns later, it belongs as a
long-press context menu at the pen tip, not as a second primary toolbar.

## Roadmap

The forward plan, in phases, is in `ROADMAP.md`. This section records what is
done and how it was built.

### Pages

A note is a list of pages. Each page has a format (A4 default; A5, Letter,
16:9, 4:3, Square, Endless, or Infinite) recognised from its width/height
(`lib/editor/pageFormats.ts`). Fixed pages (`width > 0, height > 0`) are drawn
as a sheet on a desk, ink is clipped to the sheet, and panning is clamped so
the sheet cannot be lost. Endless pages (`width > 0, height = -1`, OneNote
style) have a fixed portrait or landscape width and grow downward as content
is added; Infinite pages (`-1 × -1`) grow in every direction.

### Tier 1 — blockers for real classroom use

- [x] **Autosave.** 1.5 s after the last change; also on quit. Setting to turn off.
- [x] **Text blocks.** Text tool, textarea overlay, wrap shared with the canvas.
- [x] **Images and attachments.** Toolbar, paste, or drag and drop from the
      file manager (`import/drop.ts`); stored as archive assets.
- [x] **PDF import + annotation.** A dialog (`import/PdfImportDialog.svelte`)
      shows page thumbnails; pick pages by tapping or ranges ("1-3, 7"), then
      insert them as new pages (PDF page as background; after the current page
      or at the end) or as images on the current page. From the sidebar or the
      toolbar's insert button. Scans stored too large are detected and offered
      at their real paper size (`import/pdfScale.ts`).
- [x] **Export.** Dedicated page (`routes/export/[id]`, Ctrl+E): all/current
      pages, the lasso selection, or **regions** saved on each page (a
      format such as A4 or free-form; drag to move/resize, drag handle to
      reorder, all undoable; "Cover content" tiles the drawing). PDF, PNG, JPG, SVG; resolution and "include paper" options.
      PDF is raster (JPEG); SVG is vector.
- [x] **Touch-only operation.** Undo/redo buttons and 2-/3-finger taps.
- [x] **Highlighter.** `Stroke.opacity`, drawn with a multiply blend (`screen`
      on dark paper) so ink underneath stays crisp. The blend is isolated per layer in every
      renderer (`drawLayer` draws a layer with highlighter on a scratch
      canvas; SVG `isolation: isolate`; PDF transparency-group forms), so a
      highlighter never darkens the paper or the layers below differently
      on screen and in export.

### Tier 2 — competitive

- [x] Shapes and straightedge: hold-to-snap shapes (`shapes.ts`; keep
      the pen down after the snap to resize and turn it, `dragTransform`), the ruler
      (`ruler.ts`), and a shape tool (`figures.ts`: lines, arrows,
      rectangles, ellipses, triangles, 2D/3D coordinate axes), each shape
      saved as plain strokes
- [x] Layer panel
- [x] Page navigator with real thumbnails, reorder, duplicate
- [x] Page overview (`PageOverview.svelte`, Ctrl+G or the page counter):
      grid of all pages, drag to move (grip, or anywhere with a mouse),
      select several to duplicate/delete/merge/copy/cut/make a section,
      context menus; paste pages from the page clipboard, also from another
      note.
- [x] Sections: a section is a run of consecutive pages with the same
      `Page.section` id; every page carries the name, so section edits are
      ordinary `pages` changes and undo works unchanged. Pure helpers in
      `lib/editor/sections.ts` (tested); `contentManager.restructure(label,
      fn)` applies one as an undo step and stays on the same page. A run
      split in two becomes two sections (`splitRepeats`). Folding is view
      state (`State.collapsed_sections`), not an undo step.
- [x] Scroll mode for fixed pages (`scrollLayout.ts`, `ScrollPages.svelte`)
      and Endless vertical pages (`width > 0, height = -1`, `pageFormats.ts`):
      see "Scroll mode" below.
- [x] Pen presets (saved colour + width, one-tap switch)
- [x] Search across notes: Ctrl+K "In notes" (`common::io::search`, a `text`
      entry per file, cached in `src-tauri/src/search.rs`); tags: notebook
      settings, "Tags…" in the menu, dashboard filter (`library/tags.ts`)
- [ ] Stroke eraser vs pixel eraser; erase-by-lasso
- [x] Selection transforms: move, scale, rotate, flip, move to another page
      (`movePage.ts`), copy/cut/paste also between notes (`blockClipboard`);
      text and images keep a stored rotation, images also flips and a crop
      (see "Layers, rotation and crop")
- [ ] Snapping, stroke stabilization (straight-line snap: hold at the end)
- [x] Hold-to-switch tools: the `barrel_button` setting (lasso, or eraser /
      highlighter while held)

### Layers, rotation and crop

`lib/editor/layers.ts` has the kind helpers (`isContentLayer`, ...). A new
page gets a Background layer below "Layer 1", an imported PDF page a PDF
layer below that. The layer panel moves, hides and renames them like any
layer, but they cannot be locked, deleted or made active:
`contentManager.activeLayer` only ever names a drawing layer and falls back
to the first one. Code that picks a layer to put blocks on must skip the
special ones (`movePage.ts` does). With the `attachments_own_layer` setting,
inserted images and PDF-as-images go onto an "Attachments" drawing layer
just below Background (`contentManager.ensureAttachmentsLayer`, created in
the same undo step).

Text and images rotate around their box centre (`rotatedCorners` gives the
outline for bounds and the lasso); `transformBlock` adds the turn to
`rotation`, and `mirrorBlock` negates it and, for images, toggles a flip
(text stays readable). A crop is non-destructive (`crop.ts`): changing it
keeps the visible pixels where they are on the page (`applyImageCrop`); a
PDF page's crop (`applyPagePdfCrop`) resizes the page to the cropped part
and moves its blocks and regions along. `CropDialog.svelte` (state in
`cropDialog.svelte.ts`) opens from the lasso menu for one selected image and
from Page setup for a PDF page; Escape closes it, and undo/redo wait while
it is open.

### Scroll mode

Per note (`State.scroll`, button by the page counter). The pages form a
centred column (`scrollLayout.ts`). Everything still works on **one current
page** in its own coordinates; the others are shown as rendered images at
their offset (`ScrollPages.svelte`, LRU cache in `render/pageImages.ts`).
`canvasManager.clampPan` clamps to the whole column and, when another page
reaches the middle of the view, `switchToPage` makes it current and shifts
the pan by its offset, so the view does not move; `scrolledTo` tells the
editor's page-change effect not to refit. A pen landing on another page
switches first (`canvasController`). A note with an infinite page cannot
scroll. Touches are captured by the editor element and lifts are also
noticed window-wide: a page switch replaces the layer canvases, and a lift
lost with one left a phantom finger that turned drags into pinches.

A page rail (`PageRail.svelte`) on the right edge (left when the toolbar is
docked right) previews the page under the pointer and opens it on release;
it works in both modes. It fades out and ignores input during a canvas
gesture and for 1.2 s after, so ink near the edge cannot switch pages.

### Commands, quick open and shortcuts

Every keyboard shortcut and Quick Open command is a `CommandDef` in one
registry (`lib/commands/registry.svelte.ts`; the built-in ones in
`builtin.ts`, shortcut parsing in `shortcuts.ts`, tested). `AppShell` has the
only keydown listener and dispatches through it with the scope (editor or
dashboard) and whether a modal is up (overlay, palette, crop dialog,
notification centre). A command fires over a modal only with `allowInModal`
and in a text field only with `allowInInput`; `enabled` guards both firing
and listing. Shortcuts that must keep working over overlays (save, undo/redo
for the page overview, F5, which otherwise reloads the webview, and the
tab and window shortcuts) carry `allowInModal`. `register` returns a
disposer.

Buttons in the host chrome come from **slots** the same way
(`lib/slots/slots.svelte.ts`, built-ins in `slots/builtin.ts`, registered
in `AppShell`): `sidebarItems` is the whole dashboard sidebar except
Collapse (`bottom` items sit at the foot, `badge` and `visible` are
getters), and `toolbarItems` are the action buttons after the tools in the
editor's main bar (paste, ruler, finger drawing). Items sort by `order`
(built-ins in steps of 10, default 1000, `slots/order.ts`, tested); an id
registered again replaces the earlier item. New buttons of that kind go
into a slot, not into the markup.

`lib/palette/`: `QuickOpen.svelte` (mounted in `AppShell`) lists the current
note's pages and sections, open tabs, all notebooks (`FileSystemNavigator.
allFiles`) and the registry's commands for the scope, ranked by `fuzzy.ts`
(tested). Tab switching goes through `switchTab` / `cycleTab` in
`util/notes.svelte.ts`; `tabManager.recentlyClosed` keeps the files of the
last ten closed tabs.

### Presenter mode

F5 or the tab-bar button opens an `audience` window (`routes/present`) full
screen on a second display, or as a normal window to share in a video call.
OS *mirroring* cannot show different content on desktop, hence a separate
window on an *extended* display. The audience window renders only the page:
the root layout skips the app shell when the window label is `audience`. The
editor streams messages (`lib/present/protocol.ts`, coalesced per frame):
page per committed edit (with the asset session, so images load by URL),
view, live in-progress ink, laser.
Fit/Follow, Freeze and Blank live in `PresenterBar`. The laser tool is never
saved. On Wayland the compositor decides where the window opens.
Later: iPad/Android external displays need a native plugin (UIScene external
display role / Android `Presentation`).

### Windows and linked notes

Any number of editor windows (`main`, then `win-<n>`; `src-tauri/src/windows.rs`,
`WindowRegistry`). A file is registered to the window that has it open;
opening it elsewhere focuses that window (`focus_owner`, which skips the
asking window). A tab dragged off the bar or "Move to new window" saves and
reopens it there; the move is refused if the save fails. Window-level calls
(`quit`, `ready`, dialogs) name their window, and `emit_dialog` goes to the
focused one.

**Listen per window.** Tauri's global `listen()` also hears events sent to
other windows. Frontend listeners use `getCurrentWebviewWindow().listen`
(or `events.x(win).listen`); a global one made every window react to
another's "already open" check.

"Duplicate in new window" opens a **linked** window on the same note
(`state/linkedNotes.svelte.ts`): the owner saves and holds the file; mirrors
(`Tab.linkedOwner`) have their own page, view and undo, and share the
owner's asset session. Edits travel as block diffs (`layerDiff.ts`, tested),
mirror → owner → other mirrors, so two windows drawing at once keep both
strokes. A mirror's Ctrl+S asks the owner to save; Save As and "Save to
library" are blocked while linked. When the owner closes, Rust promotes a
mirror (`promoted`). The presenter belongs to the window that started it
(`present.rs`, `PRESENTER`). `minWidth` is 480 so windows can sit side by
side.

### Embedded notebooks in exports

Exports can carry the notebook itself (`export/embed.ts`, tested): a PNG
`rnPf` chunk, SVG metadata, or a PDF embedded file. Dropping or opening
such an export (`open_embedded_note`) opens the note as **external and
unfiled** (`Tab.unfiled`): it has no file of its own, counts as unsaved,
autosave skips it, and the editor banner offers "Save to library…".
`<cache>/embedded` is emptied at startup.

### Jot notes

Quick notes (`JotDown.svelte`, `jotStore.svelte.ts`, `commands/jot_down.rs`)
with a checkbox, a due date and a link to a page (`JotPageRef`: path, note
id, page id). Every window hears `jot-notes-changed`. The page picker
(`JotPagePicker.svelte`) shows notebooks, then the pages of one as
thumbnails; a notebook that is not open is read with `peek_note`, which
leaves the recent list alone, and its asset session is closed on leaving.

### Reordering by hold

`editor/holdReorder.svelte.ts` (`HoldReorder`, the `item` action) reorders
toolbar swatches and pen presets: hold then drag with pen or finger, drag
with a mouse; a hold without a move opens the editor. The Windows pen
press-and-hold `contextmenu` counts as the hold. Use it for any in-place
reorder.

### Tier 3 — beyond class

- [ ] Audio recording synced to strokes (tap a stroke, hear that moment)
- [ ] Mobile/tablet builds
- [ ] Sync (folder-based may be enough, given the file format)
- [x] Templates: margin, Cornell, isometric, staff and weekly planner (`paper.ts`)
- [ ] LaTeX blocks, shape/handwriting recognition
- [ ] Note linking and backlinks, custom themes

## Tech debt / known issues

Resolved in Nov 2026: the `cleanCache()` page/tab bug, viewport culling, the
manual redraw call sites, `Block` typing, the duplicated tool lists, one command
per setting, the missing format migration, and the `contentManager` ↔
`canvasManager` import cycle. Resolved in Dec 2026: text and images that
could not be rotated (format v9). Still open:

1. **History stores full before/after block arrays** per layer per entry.
   Stroke-level patches would be lighter and would make sync/merge feasible later.
2. **Text layout is measured with canvas `measureText`** and the editing
   `<textarea>` wraps with the browser's own algorithm; they agree closely but
   not perfectly for unusual text.
3. **Every page is still kept in the frontend** as JSON (strokes, text,
   asset ids). Attachments are not, but a note with thousands of strokes per
   page is loaded and saved whole.

## Recent, pinned and external notebooks

Recent and pinned notebooks are lists of paths in `data.json`
(`commands/library_state.rs`), not in the notes, so pinning never rewrites
an archive and works for files outside the library. Opening or saving any
note puts it at the top of the recent list (in Rust, `touch_recent`); the
lists are resolved with `index_file` when the dashboard loads and missing
files drop out. `OpenData.is_external` marks a note outside the notebooks
folder: the editor shows a "Save to library…" banner (or opens the dialog
automatically with `prompt_save_external`), which saves it into
the library under a fresh id (`saveToLibrary`, the original stays).
"Share .rnpf…" writes a clean copy (`library/share.ts`) with
`AssetStore::write_copy`, which leaves the tab's own file alone. Export's
Copy and the lasso menu's "Copy as image" go through `arboard`
(`commands/clipboard.rs`), whose clipboard lives as long as the app (on
Linux the app serves what it copied).

The file browser drags with pointer events (`library/dragDrop.svelte.ts`):
drop targets carry `data-drop-folder`, folder cards also `data-spring`, and
custom-ordered notebooks carry `data-notebook-index` (manual order per folder
stored under `folderOrder` in `data.json`, rebased on folder rename). Multi-select
mode (or Ctrl/Shift-click) lets several notebooks be moved or reordered at once.

## Version history

Before a save replaces a note, `keep_version` (`commands/versions.rs`)
copies the file as it was to `<app data>/versions/<note id>/<saved at ms>.rnpf`
(`common::io::versions`): at most one per 10 minutes, both since the last
version was taken and between the saves they hold. They are thinned to all
from the last hour, one per hour for a day, one per day for
`version_history_days` days (default 30; 0 keeps them with no age limit),
within a size budget per note (copies carry their attachments). The
`version_history` setting turns it off, except for the forced copy a
restore keeps; `prune_all` runs at
startup, so versions of deleted notes age out too. "Version history…" (notebook
menu, notebook settings; `VersionHistory.svelte`) lists them with previews:
"Open copy" puts one into the library as a new note, "Restore" closes the
note's tab, keeps the current file as a version, writes the old one over it
with today's title, folder and tags, and reopens it.

## Updates

`tauri-plugin-updater` (desktop) checks the `latest.json` of the GitHub
release tagged `updater`, signed with the updater key (public key in
`tauri.conf.json`, private key and password only in the repo secrets
`TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD`; losing it strands every
install). `release.yml` builds with `tauri.release.conf.json`
(`createUpdaterArtifacts`, so local builds need no key) and uploads
`latest.json` to the draft; publishing it runs `updater.yml`, which copies
that file into the `updater` release. Drafts never reach users;
pre-releases do. `latest.json` there is the alpha channel (every
published release; what every build up to now reads, so its meaning must
not change); `stable.json` gets only full releases, for stable builds and
a later "Alpha updates" setting.

`update_support` says whether this copy can replace itself: the NSIS
installer and the AppImage (`APPIMAGE` set) can; dev builds and
`.deb`/`.rpm` installs cannot, and show no update UI. A portable copy
reports `Portable`: About says to replace the app file by hand.
`updater.svelte.ts` checks on start only with the `update_checks` setting
(`null` until the home page has asked once), and installs only from
Settings → About, after saving every tab; it then restarts (on Windows the
installer does).

## Portable mode

A `portable` file or folder beside the executable (beside the `.AppImage`
on Linux) keeps all app data (`data.json`, `notebooks/`, `versions/`,
`cache/` and the webview profile) in a `data/` folder there instead of the
OS profile folders. Rust code asks `util/paths.rs` (`data_dir`,
`cache_dir`) for these locations, never `app.path()` directly.

## Plugins

`<data>/plugins/<id>/manifest.json` (`id` = folder name, `name`,
`version`, `apiVersion`, optional `description`, `author`, `main` =
`main.js`) plus an ES module whose default export (or `activate`) gets the
`PluginApi` (`lib/plugins/plugins.ts`) and may return a cleanup. Rust
(`src-tauri/src/plugins.rs`, tested) scans the folders and serves an
enabled plugin's files from `rnplugin://localhost/<id>/<path>`; every
editor window loads the enabled ones at start (`startPlugins` in
`AppShell`) and follows `plugins-changed`. Everything registered through
the API (commands, sidebar and toolbar items, all ids prefixed
`plugin:<id>:`) is tracked and removed when the plugin is turned off.
Settings → Plugins lists them. `--safe-mode` loads none.

**Importers** (`registerImporter`, `lib/plugins/importers.svelte.ts`)
open other apps' files as notebooks. An importer returns an
`ImportedNote` (`plugins/importTypes.ts`: pages in content units, blocks
without ids, attachments as Blobs, shapes as `Shape`s), never `NoteData`,
so format changes stay inside the app. `editor/import/importNote.svelte.ts`
stores each Blob once in a fresh asset session (PDF pages rendered as
JPEG backgrounds), builds the pages (`importedNote.ts`, tested) and opens
the note unfiled, like an embedded export. Rust passes dropped files that
are not notes, images or PDFs on as `application/octet-stream`
(`dropped_mime`), and `drop.ts` hands them to the importer for their
extension. "Import…" (sidebar, Quick Open) shows only while an importer
is registered.

Plugins built in this repo live in `plugins/<id>/` (TypeScript, `bun run
build` bundles `dist/main.js` + `manifest.json`, `bun test` runs their
tests, in CI too); copy `dist/` into the plugins folder as `<id>/` to
install. `release.yml` attaches each as `RedNotes-Plus_<version>_<id>-plugin.zip`.
`plugins/goodnotes/` imports `.goodnotes` notebooks.

**Trust model (decided Dec 2026): full access, explicit consent.** An
enabled plugin runs in the webview with everything the app can do. So:
nothing is enabled by default, and a plugin can never enable itself or
another plugin. Only `enable_plugin` enables, and only after the user
says yes in the `plugin-consent` window (`routes/plugin-consent`), which
Rust opens. That window never loads plugins (the root layout skips the
app shell for it, as for `audience`), and `answer_plugin_consent` /
`plugin_consent_request` ignore every other window label, which webview
code cannot fake. The editor windows may not create, script or navigate
windows (`core:default` has no such permission; never add one); closing
the consent window counts as no. An in-app overlay would not do: a
plugin could click it. Consent lives in `<data>/plugin-consent.json`,
written only by Rust; the webview has no store or fs permission, so
nothing in it can write that file (never add `store:` or `fs:`
permissions to the `default` capability). Consent records a hash of the
manifest and main file, so changed code is off until confirmed again
(`PluginInfo.fingerprint`; a window reloads a plugin whose hash changed).
Disabling needs no confirmation.

## Notifications

Toasts (`popupManager.add`) are also kept in a history of the last 50
(`state/popupHistory.ts`, tested), shown in the notification centre
(`NotificationCenter.svelte`, bell in the tab bar). Destructive and warning
toasts default to `permanent`, the rest to `temporary`; a toast may carry
one `action` button and then stays longer. Hovering a toast pauses its
timer; dismissing it resumes the queue.

## File problems

`get_notebooks` returns the folder tree **and** `problems`: files that could
not be indexed, classified by `common::io::index::FileProblem` (newer version,
unknown version, damaged, not a note, unreadable). They are listed on the
dashboard's Problems page (sidebar badge + home banner) with "Show in folder"
(opener plugin) and "Move to trash" (`trash_note_file`, which only accepts
`.rnpf` files inside the notebooks folder and uses the system trash).

## Notebook management

Notebooks have a context menu (`use:contextMenu` action: right-click, or a
long press with pen/touch; plus a ⋯ button) with Open, Rename, Move to folder,
Tags, Duplicate, Show in file manager and Move to trash; folders have Open and
Rename. Commands live in `commands/library.rs` and rewrite metadata with
`Rnpf::update_meta`, after checking the path is a note in the notebooks
folder. A notebook that is **open in a tab** is changed in the tab and saved
from there instead, or the tab's next save would undo the change. Folders
exist only as `Meta.folder` of the notes in them, so renaming a folder rewrites
every note below it (`rename_folder`).

## UI/UX issues

- **Dark paper:** low-contrast ink is drawn lighter on dark paper, and
  "Dark pages" shows light pages dark on screen only (`inkColor.ts`). Text
  and images are not adapted beyond the text colour; photos stay as they
  are.
- **Thumbnails** render only once scrolled near the view, and are cached by
  page and content identity (`PageThumbnail.svelte`), shared by the side
  panel and the overview. An edited page still re-renders its thumbnail
  (debounced) as a whole.

## Conventions

- UI follows `STYLE.md`.

- Import library code via `#lib/...` **with the file extension**
  (`#lib/tauri/bindings.ts`, `#lib/state/tabManager.svelte.ts`); it is a Node
  subpath import in `package.json`. `$lib` no longer exists in SvelteKit 3.
- `resolve()` takes route ids, which include route groups: home is
  `resolve("/(dashboard)")`, not `resolve("/")`.
- Runes (`$state`, `$state.snapshot`, ...) only in `.svelte` / `.svelte.ts`
  files. In a plain `.ts` file they type-check and build, then throw
  `rune_outside_svelte` at runtime; `src/lib/runes.test.ts` guards this.
- Rendering errors show `ErrorPanel` (a `<svelte:boundary>` in the editor
  layout and the app shell) instead of silently navigating away; other
  uncaught errors and rejected promises show a toast (`AppShell`).
- No `<style>` blocks in components; put shared CSS in `app.css` (Tailwind
  `@theme` / `@layer components`). Component style blocks become virtual CSS
  modules, and a stale webview after a dev-server restart could make Tailwind
  parse a whole `.svelte` file as CSS ("Invalid declaration").
- `specta`/`tauri-specta` are pinned to their current release candidates on
  purpose: newer ones type every `f32` as `number | null`.

- Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`) — not stores.
- Tailwind v4 with semantic tokens (`bg-base-1`, `text-content-2`, `fill-primary`),
  derived from Catppuccin Mocha. Do not hard-code palette hexes in components.
- Icons come from `@tabler/icons-svelte`.
- Interactive elements use `active:scale-95` / `active:scale-90` for feedback.
- UI that overlays the canvas must carry `data-ui="true"` so `isUIEvent()` in
  `canvasController` ignores it — only needed for elements _inside_ the
  `use:canvasController` element.
- The author writes much of the code and hands parts of the work to AI assistants
  when asked. Keep changes reviewable: one concern per commit, following the
  existing structure, no unrelated rewrites.
