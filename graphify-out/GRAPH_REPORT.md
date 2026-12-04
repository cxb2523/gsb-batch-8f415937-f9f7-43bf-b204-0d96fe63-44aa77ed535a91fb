# Graph Report - notes-plus  (2026-11-30)

## Corpus Check
- 257 files · ~129,890 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 11 file(s) not represented in the graph (top: (none) 4, .toml 2, .xml 2)

## Summary
- 2472 nodes · 6064 edges · 105 communities (93 shown, 12 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 215 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `25e015d1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Rust Note Data Structs
- PageOverview.svelte
- present/+page.svelte
- canvasManager.svelte.ts
- Tauri Notes Commands and Errors
- SVG Paper and Background Rendering
- image.ts
- Export Page UI and Modes
- Lasso Context Menu
- Editor Toolbar and Presets
- #lib
- display_error.rs
- Page Settings and Modal Overlays
- Project Docs and Architecture
- QuickOpen.svelte
- browser.ts
- GitHub Release Workflow
- Block Drawing and Text Overlay
- FillPicker.svelte
- Point2D
- registry.ts
- PageThumbnail.svelte
- app_src_lib_tauri_bindings
- Full-Text Search Index (Rust)
- Library Directory Indexing (Rust)
- PDF Import Dialog and Ranges
- CanvasManager Viewport and Painting
- Color Picker and Conversion
- Stroke Shape Recognition
- RnpfError
- Backend Settings Commands (Rust)
- GitHub CI Workflow
- ContentManager Note Accessors
- Backend Asset Sessions (Rust)
- Tauri App Builder and Lifecycle
- ViewControls.svelte
- Ruler Geometry and Snapping
- Pointer and Touch Input Controller
- jot_down.rs
- contextMenu
- LassoManager Selection Operations
- Library File Commands (Rust)
- Tauri Application Configuration
- Library Folder Navigation
- Editor Workspace Persistence
- export.rs
- Recent and Pinned Library State
- Frontend Runtime Dependencies
- Notebook Action Dialogs
- Export Region Layout
- Continuous Scroll Column Layout
- Undo/Redo History Manager
- Native Drag-and-Drop Events (Rust)
- Notebook Settings and Tagging
- Brand Identity and Desktop Icons
- Dark-Paper Ink Color Adaptation
- actions.svelte.ts
- Folder Picker Component
- iOS AppIcon Asset Set
- RNPF Archive Constants and Decoding
- RNPF Format Migrations (v2-v7)
- canvasBounds.ts
- Frontend Dev Dependencies
- textHandlers.ts
- TabManager and Tab State
- Android Adaptive Launcher Icons
- AppShell.svelte
- TextEditor State and Redraw Scheduler
- Geometric Figures and Axes
- FileBrowser.svelte
- openPdf
- Scroll Page Bitmap Cache
- NoteCard.svelte
- DatePicker.svelte
- editor/svg.ts
- AssetStore
- Root Layout and Typography
- Custom Slider Component
- defaultsStore.svelte.ts
- Vite and SvelteKit Build Config
- Bindings Script and Runes Tests
- Toolbar Settings Persistence
- Package Scripts
- Stylus Barrel Button Overrides
- Pen Presets Management
- Ruler Overlay Component
- fsStore.svelte.ts
- laserHandlers.ts
- ContextMenu UI Component
- Selection Z-Order Arrangement
- listenAll
- Library Draggable Directive
- FromToBin
- lassoHandlers.ts
- TypeScript Configuration
- Color Input and Swatch
- Tauri Default Capabilities
- fuzzy.ts
- Tauri Windows Build Script
- SvelteKit Static SSR Config
- Cargo Crate Manifests

## God Nodes (most connected - your core abstractions)
1. `CanvasManager` - 84 edges
2. `ContentManager` - 81 edges
3. `RnpfError` - 56 edges
4. `LassoManager` - 48 edges
5. `TabManager` - 38 edges
6. `vitest` - 38 edges
7. `contentManager` - 37 edges
8. `@tabler/icons-svelte` - 36 edges
9. `Point2D` - 30 edges
10. `tabManager` - 27 edges

## Surprising Connections (you probably didn't know these)
- `valid_id()` --calls--> `is_valid_asset_id()`  [INFERRED]
  app/src-tauri/src/assets.rs → common/src/io/archive.rs
- `get_notebooks()` --calls--> `build_index()`  [INFERRED]
  app/src-tauri/src/commands/data.rs → common/src/io/index.rs
- `rename_folder()` --calls--> `build_index()`  [INFERRED]
  app/src-tauri/src/commands/library.rs → common/src/io/index.rs
- `get_recent_files()` --calls--> `build_index()`  [INFERRED]
  app/src-tauri/src/commands/library_state.rs → common/src/io/index.rs
- `entry()` --calls--> `index_file()`  [INFERRED]
  app/src-tauri/src/commands/library_state.rs → common/src/io/index.rs

## Import Cycles
- 1-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/data.rs`
- 1-file cycle: `app/src-tauri/src/commands/library.rs -> app/src-tauri/src/commands/library.rs`
- 1-file cycle: `app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/library_state.rs`
- 1-file cycle: `common/src/structs/data/meta.rs -> common/src/structs/data/meta.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/io/migrate.rs -> common/src/io/archive.rs`
- 2-file cycle: `app/src-tauri/src/util/handle_drag_drop.rs -> app/src-tauri/src/util/mod.rs -> app/src-tauri/src/util/handle_drag_drop.rs`
- 2-file cycle: `app/src-tauri/src/commands/export.rs -> app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/export.rs`
- 2-file cycle: `common/src/structs/data/mod.rs -> common/src/structs/data/note.rs -> common/src/structs/data/mod.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/index.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/archive.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/events/mod.rs -> app/src-tauri/src/util/dialog.rs -> app/src-tauri/src/events/mod.rs`
- 2-file cycle: `app/src/lib/state/contentManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/state/contentManager.svelte.ts`
- 3-file cycle: `common/src/io/archive.rs -> common/src/structs/data/meta.rs -> common/src/io/index.rs -> common/src/io/archive.rs`
- 3-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/index.rs -> common/src/io/archive.rs -> app/src-tauri/src/structs/error.rs`
- 3-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/display_error.rs -> common/src/io/index.rs -> app/src-tauri/src/structs/error.rs`
- 3-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/structs/error.rs`
- 3-file cycle: `app/src-tauri/src/commands/notes.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/commands/notes.rs`
- 3-file cycle: `app/src-tauri/src/commands/notes.rs -> app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/commands/notes.rs`

## Hyperedges (group relationships)
- **Cross-Platform Tauri Webview Strategy** — claude_tauri_over_gpui_decision, roadmap_cross_platform_strategy, roadmap_linux_parity_track, roadmap_android_tablet_track [EXTRACTED 1.00]
- **Immutability-Driven Reactive Rendering & History Pipeline** — claude_immutability_rule, claude_frontend_state_singletons, claude_layered_canvas_rendering, roadmap_phase7_under_the_hood [EXTRACTED 1.00]
- **Custom-Protocol Asset & Plugin Serving Architecture** — claude_asset_session_store, claude_rnpf_file_format, claude_presenter_mode, roadmap_plugin_system [INFERRED 0.85]
- **Notes+ Android Adaptive Launcher Icon Set (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_round_icon [INFERRED 0.95]
- **Android Standard Launcher Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_icon [INFERRED 0.95]
- **Android Adaptive Foreground Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_foreground_icon [INFERRED 0.95]
- **Android Round Launcher Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_round_icon [INFERRED 0.95]
- **Notes+ iOS AppIcon Multi-Resolution Asset Set** — app_src_tauri_icons_ios_appicon_20x20_1x_icon, app_src_tauri_icons_ios_appicon_20x20_2x_1_icon, app_src_tauri_icons_ios_appicon_20x20_2x_icon, app_src_tauri_icons_ios_appicon_20x20_3x_icon, app_src_tauri_icons_ios_appicon_29x29_1x_icon, app_src_tauri_icons_ios_appicon_29x29_2x_1_icon, app_src_tauri_icons_ios_appicon_29x29_2x_icon, app_src_tauri_icons_ios_appicon_29x29_3x_icon, app_src_tauri_icons_ios_appicon_40x40_1x_icon, app_src_tauri_icons_ios_appicon_40x40_2x_1_icon, app_src_tauri_icons_ios_appicon_40x40_2x_icon, app_src_tauri_icons_ios_appicon_40x40_3x_icon, app_src_tauri_icons_ios_appicon_512_2x_icon, app_src_tauri_icons_ios_appicon_60x60_2x_icon, app_src_tauri_icons_ios_appicon_60x60_3x_icon, app_src_tauri_icons_ios_appicon_76x76_1x_icon, app_src_tauri_icons_ios_appicon_76x76_2x_icon, app_src_tauri_icons_ios_appicon_83_5x83_5_2x_icon [INFERRED 0.95]
- **Notes+ Cross-Platform Visual Brand Identity Assets** — app_static_favicon, app_src_lib_components_notes_static, app_src_tauri_icons_icon, app_static_favicon_notes_plus_brand_motif [INFERRED 0.95]
- **Tauri Desktop Multi-Resolution Icon Set** — app_src_tauri_icons_icon, app_src_tauri_icons_32x32, app_src_tauri_icons_64x64, app_src_tauri_icons_128x128, app_src_tauri_icons_128x128_2x [INFERRED 0.95]
- **Windows Store and AppX Tile Logo Set** — app_src_tauri_icons_icon, app_src_tauri_icons_storelogo, app_src_tauri_icons_square30x30logo, app_src_tauri_icons_square44x44logo, app_src_tauri_icons_square71x71logo, app_src_tauri_icons_square89x89logo, app_src_tauri_icons_square107x107logo, app_src_tauri_icons_square142x142logo, app_src_tauri_icons_square150x150logo, app_src_tauri_icons_square284x284logo, app_src_tauri_icons_square310x310logo [INFERRED 0.95]

## Communities (105 total, 12 thin omitted)

### Community 0 - "Rust Note Data Structs"
Cohesion: 0.06
Nodes (32): get_defaults(), A4_HEIGHT, A4_WIDTH, BackgroundPattern, Cornell, Dots, Isometric, Lines (+24 more)

### Community 1 - "PageOverview.svelte"
Cohesion: 0.06
Nodes (50): clip, clipLabel, close(), drag, dragged, Drop, drop, endDrag() (+42 more)

### Community 2 - "present/+page.svelte"
Cohesion: 0.10
Nodes (44): adaptInk(), pageDateLabel(), contentBounds(), CSS_PX_PER_UNIT, detectFormat(), ENDLESS_GROW_MARGIN, endlessBounds(), endlessMinHeight() (+36 more)

### Community 3 - "canvasManager.svelte.ts"
Cohesion: 0.08
Nodes (42): firstButton, tabToClose, visible, LassoMode, DEFAULT_FILL, onPaint(), Painter, painters (+34 more)

### Community 4 - "Tauri Notes Commands and Errors"
Cohesion: 0.10
Nodes (35): add_asset(), close_asset_session(), copy_assets(), is_library_note(), new_note(), open_notes(), open_notes_dialog(), open_paths() (+27 more)

### Community 5 - "SVG Paper and Background Rendering"
Cohesion: 0.08
Nodes (40): {
    color,
    scale,
    pattern,
  }, guides, id, tile, PAGE_DATE, area, background, dateLabel (+32 more)

### Community 6 - "image.ts"
Cohesion: 0.15
Nodes (14): dropPoint(), handleDroppedFiles(), decode(), insertImageFile(), normalize(), readAsDataUrl(), isPdf(), PdfImport (+6 more)

### Community 7 - "Export Page UI and Modes"
Cohesion: 0.04
Nodes (61): assetDataUrl(), Assets, schemeBase(), usedAssets(), baseName(), canCopy(), canvasBytes(), copyExport() (+53 more)

### Community 8 - "Lasso Context Menu"
Cohesion: 0.05
Nodes (31): ARRANGE, arrangeOpen, below, box, color, colorOpen, commonWidth, custom (+23 more)

### Community 9 - "Editor Toolbar and Presets"
Cohesion: 0.06
Nodes (27): colors, current, def, dock, editingIndex, figureOpen, fillOpen, gripMove() (+19 more)

### Community 10 - "#lib"
Cohesion: 0.07
Nodes (27): {
    value = $bindable(),
    onClose,
    onDelete,
    canDelete = true,
  }, attachments, count, inEditor, label, notebooks, plural(), copied (+19 more)

### Community 11 - "display_error.rs"
Cohesion: 0.14
Nodes (13): AppError, Args, Index, Rnpf, Tauri, Result, Result<T>, ResultExt (+5 more)

### Community 12 - "Page Settings and Modal Overlays"
Cohesion: 0.08
Nodes (18): alike, chooseFormat(), chooseOrientation(), detected, exactScale, icon(), orientation, page (+10 more)

### Community 13 - "Project Docs and Architecture"
Cohesion: 0.08
Nodes (24): SvelteKit Root HTML Shell (app.html), Dark Paper Ink Adaptation, Frontend State Singletons (Svelte 5 Runes), Ink Denoising & Outlining Pipeline, Library, External, Recent & Pinned Notebooks, NoteData Data Model, Presenter Mode (Audience Window), Quick Open Palette & Shortcut Routing (+16 more)

### Community 14 - "QuickOpen.svelte"
Cohesion: 0.06
Nodes (34): compact, insertPdf(), renaming, assignTab(), hasActiveTab, hasTabs, horizontalWheel(), merged (+26 more)

### Community 15 - "browser.ts"
Cohesion: 0.12
Nodes (18): setFolderOrder(), BrowserPrefs, BrowserView, collator, DEFAULT_PREFS, folderDropPath(), loadPrefs(), notebookMoves() (+10 more)

### Community 16 - "GitHub Release Workflow"
Cohesion: 0.06
Nodes (34): env, name, runs-on, steps, strategy, GITHUB_TOKEN, NO_STRIP, name (+26 more)

### Community 17 - "Block Drawing and Text Overlay"
Cohesion: 0.09
Nodes (27): blockVisibleIn(), recolorBlock(), StrokeBlock, fillPathData(), isClosedStroke(), strokeFill(), square, TINT_OPACITY (+19 more)

### Community 18 - "FillPicker.svelte"
Cohesion: 0.40
Nodes (3): MODES, {
    value,
    palette,
    ink,
    onchange,
    oncommit,
  }, FillMode

### Community 19 - "Point2D"
Cohesion: 0.21
Nodes (6): Similarity, EdgeLine, RulerPose, ScaleHandle, RulerManager, Point2D

### Community 20 - "registry.ts"
Cohesion: 0.17
Nodes (8): highlighter, pen, defaultColors(), defaultSizes(), Palette, TOOL_IDS, toolDef(), TOOLS

### Community 21 - "PageThumbnail.svelte"
Cohesion: 0.20
Nodes (6): cache, near, observe(), { page, maxSize = 240 }, ratio, src

### Community 22 - "app_src_lib_tauri_bindings"
Cohesion: 0.06
Nodes (37): assertNever(), blockAsset(), blockBounds(), blockColor(), blockInPolygon(), inside(), boundsCache, clearTextBounds() (+29 more)

### Community 23 - "Full-Text Search Index (Rust)"
Cohesion: 0.12
Nodes (19): Entry, SearchCache, finds_titles_then_pages_with_snippets(), fold(), folds_case_and_accents(), needs_every_word_and_counts_the_title_for_its_pages(), note(), NoteText (+11 more)

### Community 24 - "Library Directory Indexing (Rust)"
Cohesion: 0.08
Nodes (26): build_index(), classifies_problems(), classify(), detail(), err_not_found(), File, index_file(), IndexError (+18 more)

### Community 25 - "PDF Import Dialog and Ranges"
Cohesion: 0.06
Nodes (37): formatPageRanges(), parsePageRanges(), importPdfPages(), PdfDestination, PdfSource, applyRange(), at, chosen (+29 more)

### Community 26 - "CanvasManager Viewport and Painting"
Cohesion: 0.08
Nodes (3): CanvasManager, ink(), clamp()

### Community 27 - "Color Picker and Conversion"
Cohesion: 0.11
Nodes (26): commit(), h, hexInput, hueColor, onHexBlur(), onHexInput(), onSvDown(), onSvMove() (+18 more)

### Community 28 - "Stroke Shape Recognition"
Cohesion: 0.14
Nodes (20): boxCenter(), diagonal(), dist(), dragTransform(), EDGE_STEPS, edgePoints(), ellipseError(), findCorners() (+12 more)

### Community 29 - "RnpfError"
Cohesion: 0.12
Nodes (14): is_valid_asset_id(), read_bounded(), Rnpf, RnpfError, ArchiveError, FileError, InvalidAsset, InvalidFile (+6 more)

### Community 30 - "Backend Settings Commands (Rust)"
Cohesion: 0.11
Nodes (23): get_settings(), load_settings(), save_settings(), set_settings(), SettingsUpdate, BarrelButton, Eraser, Highlighter (+15 more)

### Community 31 - "GitHub CI Workflow"
Cohesion: 0.07
Nodes (27): name, runs-on, steps, strategy, concurrency, cancel-in-progress, group, name (+19 more)

### Community 33 - "Backend Asset Sessions (Rust)"
Cohesion: 0.10
Nodes (9): Location, Cache, File, note_with_images(), SCHEME, Session, SessionSlot, AssetFile (+1 more)

### Community 34 - "Tauri App Builder and Lifecycle"
Cohesion: 0.18
Nodes (6): quit(), ready(), AUDIENCE, Presenting, start_presenting(), stop_presenting()

### Community 35 - "ViewControls.svelte"
Cohesion: 0.18
Nodes (8): atEnd, current, draft, editing, holdStart(), pageCount, startEdit(), zoomWidth

### Community 36 - "Ruler Geometry and Snapping"
Cohesion: 0.16
Nodes (18): along(), EDGE_MARGIN, GRIDS, gridStep(), hitRuler(), moveRuler(), normalize(), pointOn() (+10 more)

### Community 37 - "Pointer and Touch Input Controller"
Cohesion: 0.20
Nodes (20): canvasController(), callHandler(), cancelInk(), endInk(), gestureNow(), inkDone(), inkMove(), isUIEvent() (+12 more)

### Community 38 - "jot_down.rs"
Cohesion: 0.13
Nodes (8): list_jot_notes(), load_jot_notes(), save_jot_notes(), set_jot_notes(), create_main_window(), run(), export_bindings(), get_builder()

### Community 39 - "contextMenu"
Cohesion: 0.28
Nodes (3): contextMenu(), cancel(), onPointerMove()

### Community 40 - "LassoManager Selection Operations"
Cohesion: 0.09
Nodes (10): cloneBlock(), newId(), translateBlock(), fillFields(), isClosedShape(), withoutFill(), mergePages(), LassoManager (+2 more)

### Community 41 - "Library File Commands (Rust)"
Cohesion: 0.19
Nodes (19): checked_note_path(), get_notebooks(), Notebooks, notebooks_dir(), only_notes_inside_the_folder_are_accepted(), search_notes(), trash_note_file(), duplicate_note() (+11 more)

### Community 42 - "Tauri Application Configuration"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 43 - "Library Folder Navigation"
Cohesion: 0.13
Nodes (9): count(), scan(), FileSystemNavigator, walk(), FolderEntry, getAllFolders(), isFile(), isFolder() (+1 more)

### Community 44 - "Editor Workspace Persistence"
Cohesion: 0.14
Nodes (14): Figure, parseShapeFill(), ShapeFill, loadWorkspace(), saveWorkspace(), loadWorkspace(), ranges, store (+6 more)

### Community 45 - "export.rs"
Cohesion: 0.15
Nodes (13): CLIPBOARD, copy_image(), copy_png(), copy_text(), with_clipboard(), export_file(), export_files(), ExportedFile (+5 more)

### Community 46 - "Recent and Pinned Library State"
Cohesion: 0.17
Nodes (24): clear_recent_files(), compares_paths_like_the_file_system(), DATA_LOCK, entry(), FOLDER_ORDER_KEY, get_folder_orders(), get_pinned_files(), get_recent_files() (+16 more)

### Community 47 - "Frontend Runtime Dependencies"
Cohesion: 0.14
Nodes (17): dependencies, @tauri-apps/api@^2.12.5, @tauri-apps/plugin-dialog@^2.8.4, @tauri-apps/plugin-fs@^2.7.1, @tauri-apps/plugin-notification@~2.8.1, @tauri-apps/plugin-store@~2.5.1, description, imports (+9 more)

### Community 48 - "Notebook Action Dialogs"
Cohesion: 0.12
Nodes (25): allPages, busy, canConfirm, close(), confirm(), confirmLabel, d, folder (+17 more)

### Community 49 - "Export Region Layout"
Cohesion: 0.12
Nodes (18): drag, {
    regions,
    selected = $bindable(),
    offset = 0,
    onreorder,
    onremove,
  }, rowHeight, target, coverContent(), FIXED_FORMATS, FixedFormat, fixedFormat() (+10 more)

### Community 50 - "Continuous Scroll Column Layout"
Cohesion: 0.18
Nodes (11): columnBounds(), columnLayout(), offsetFrom(), PAGE_GAP, pageAtPoint(), pageAtY(), Size, Slot (+3 more)

### Community 51 - "Undo/Redo History Manager"
Cohesion: 0.13
Nodes (3): HistoryManager, idsChanged(), itemsChanged()

### Community 52 - "Native Drag-and-Drop Events (Rust)"
Cohesion: 0.22
Nodes (10): open_and_emit(), DragDropFileEvent, attachment_mime(), counts(), handle_drag_drop(), NONE, recognises_images_and_pdfs(), accepts_rnpf_regardless_of_case() (+2 more)

### Community 53 - "Notebook Settings and Tagging"
Cohesion: 0.24
Nodes (10): tagged, add(), draft, {
    id,
    tags,
    suggestions = [],
    onChange,
  }, keydown(), offered, remove(), allTags() (+2 more)

### Community 54 - "Brand Identity and Desktop Icons"
Cohesion: 0.12
Nodes (20): Notes+ Static UI Brand Icon SVG (Monochrome currentColor), Theme-Adaptive Monochrome Alpha Mask (currentColor), Notes+ Desktop App Icon 128x128 PNG, Notes+ Desktop App Icon 128x128@2x HiDPI PNG, Notes+ Desktop App Icon 32x32 PNG, Notes+ Desktop App Icon 64x64 PNG, Notes+ Master Desktop App Icon PNG (Tauri Master Raster), Notes+ Windows Store Square107x107Logo PNG (+12 more)

### Community 55 - "Dark-Paper Ink Color Adaptation"
Cohesion: 0.23
Nodes (16): adapt(), cache, contrast(), displayPaper(), flip(), fromLinear(), fromOklab(), isDarkPaper() (+8 more)

### Community 56 - "actions.svelte.ts"
Cohesion: 0.16
Nodes (20): quit(), saveTab(), clearRecent(), duplicateNotebook(), isPinned(), libraryDialog, openForDialog(), openNotebook() (+12 more)

### Community 57 - "Folder Picker Component"
Cohesion: 0.13
Nodes (14): active, folders, {
    id,
    value = $bindable(),
    onchange,
  }, keydown(), normalize(), open, Option, options (+6 more)

### Community 58 - "iOS AppIcon Asset Set"
Cohesion: 0.12
Nodes (19): iOS AppIcon 20x20@1x (20x20px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x-1 (40x40px Notifications Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x (40x40px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@3x (60x60px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@1x (29x29px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x-1 (58x58px Settings Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x (58x58px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@3x (87x87px Settings, Diagonal Gradient Pencil & Plus) (+11 more)

### Community 59 - "RNPF Archive Constants and Decoding"
Cohesion: 0.09
Nodes (18): ASSET_INDEX, AssetSources, AssetSources<'a>, .NONE, copies_assets_from_the_source_archive(), decode_data_url(), decodes_data_urls(), MAX_DATA_ENTRY_BYTES (+10 more)

### Community 60 - "RNPF Format Migrations (v2-v7)"
Cohesion: 0.22
Nodes (17): current_version_is_untouched(), filled_strokes_round_trip(), migrate_content(), migrates_v2_strokes(), OLDEST_SUPPORTED_VERSION, parse_version(), parses_versions(), rejects_malformed_blocks() (+9 more)

### Community 61 - "canvasBounds.ts"
Cohesion: 0.07
Nodes (27): {
    page,
    area,
    pixelWidth,
    paper = true,
    only,
  }, src, ExportJob, boxH, boxW, draft, extent, fitExtent() (+19 more)

### Community 62 - "Frontend Dev Dependencies"
Cohesion: 0.12
Nodes (16): devDependencies, perfect-freehand@^1.2.3, svelte@^5.57.3, svelte-check@^4.7.8, @tabler/icons-svelte@^3.52.0, tailwindcss@^4.3.5, @tauri-apps/cli@^2.12.5, @types/bun@^1.4.4 (+8 more)

### Community 63 - "textHandlers.ts"
Cohesion: 0.13
Nodes (6): eraser, ToolDef, shape, text, ToolHandler, ToolHandlers

### Community 64 - "TabManager and Tab State"
Cohesion: 0.12
Nodes (6): sessionAssets(), handleSave(), preview(), SaveToken, Tab, TabManager

### Community 65 - "Android Adaptive Launcher Icons"
Cohesion: 0.31
Nodes (16): Android hdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android mdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android xhdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android xhdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus) (+8 more)

### Community 66 - "AppShell.svelte"
Cohesion: 0.11
Nodes (20): { children }, openNote(), useAutosave(), textEditor, jotStore, settingsStore, TitleBar, titleBar (+12 more)

### Community 67 - "TextEditor State and Redraw Scheduler"
Cohesion: 0.16
Nodes (4): TextBlock, requestRedraw(), TextDraft, TextEditor

### Community 68 - "Geometric Figures and Axes"
Cohesion: 0.21
Nodes (10): arrowHead(), axis(), FIGURE_LABELS, figureIcon(), FIGURES, figureShapes(), ORIGIN_3D, shapeSvgPath() (+2 more)

### Community 69 - "FileBrowser.svelte"
Cohesion: 0.08
Nodes (20): afterDrop(), clearSelection(), crumbs, customOrder, dateFormat, files, folders, fs (+12 more)

### Community 70 - "openPdf"
Cohesion: 0.20
Nodes (4): pdfjs-dist@^6, openPdf(), render(), pdfjs-dist

### Community 71 - "Scroll Page Bitmap Cache"
Cohesion: 0.25
Nodes (12): cache, cachedImage(), imageKey(), imageScale(), pageDeps(), PageImage, renderImage(), sameDeps() (+4 more)

### Community 72 - "NoteCard.svelte"
Cohesion: 0.16
Nodes (14): dateFormat, dragged, {
    file,
    onclick,
    external = false,
    onremove,
    canDrag = false,
    dragItem,
    reorder,
    onDrop,
    notebookIndex,
    selecting = false,
    selected = false,
  }, item(), menu(), pinned, opening, file() (+6 more)

### Community 73 - "DatePicker.svelte"
Cohesion: 0.07
Nodes (37): commitTime(), days, hours, id, minutes, month, monthFormat, open (+29 more)

### Community 74 - "editor/svg.ts"
Cohesion: 0.06
Nodes (31): {
    id,
    checked = $bindable(),
    label,
    description,
    onChange,
  }, denoise(), gridStep(), staircase, PRESSURE_THINNING, pressurePreview(), eraseEntry(), LaserManager (+23 more)

### Community 75 - "AssetStore"
Cohesion: 0.42
Nodes (3): AssetStore, keeps_dropped_attachments_for_undo(), valid_id()

### Community 76 - "Root Layout and Typography"
Cohesion: 0.18
Nodes (6): @fontsource-variable/funnel-display@^5.3.0, @fontsource-variable/funnel-sans@^5.3.0, AUDIENCE, { children }, @fontsource-variable/funnel-display, @fontsource-variable/funnel-sans

### Community 77 - "Custom Slider Component"
Cohesion: 0.18
Nodes (7): decimals, dragging, el, fraction, set(), snap(), {
    value,
    min,
    max,
    step = 1,
    label,
    track,
    thumb,
    onchange,
    oncommit,
  }

### Community 78 - "defaultsStore.svelte.ts"
Cohesion: 0.29
Nodes (5): defaultLayer, defaultNote, defaultPage, EMPTY_NOTE, deepFreeze()

### Community 79 - "Vite and SvelteKit Build Config"
Cohesion: 0.18
Nodes (10): @sveltejs/adapter-static@^4.0.0, @sveltejs/kit@^3.0.0, @sveltejs/vite-plugin-svelte@^7.3.1, @tailwindcss/vite@^4.3.5, vite@^8.3.8, @sveltejs/adapter-static, @sveltejs/kit, @sveltejs/vite-plugin-svelte (+2 more)

### Community 80 - "Bindings Script and Runes Tests"
Cohesion: 0.20
Nodes (5): args, root, run, root, tsFiles()

### Community 81 - "Toolbar Settings Persistence"
Cohesion: 0.18
Nodes (11): saveCustom(), applyPreset(), closeEditor(), deleteColor(), gripKey(), gripUp(), persistColors(), presetMenu() (+3 more)

### Community 82 - "Package Scripts"
Cohesion: 0.20
Nodes (10): scripts, bindings, build, check, check:watch, dev, prebuild, preview (+2 more)

### Community 83 - "Stylus Barrel Button Overrides"
Cohesion: 0.36
Nodes (7): BarrelAction, BUTTON_AUXILIARY, BUTTON_ERASER, BUTTON_PRIMARY, BUTTON_SECONDARY, PenOverride, penOverride()

### Community 84 - "Pen Presets Management"
Cohesion: 0.36
Nodes (7): isCurrentPreset(), MAX_PRESETS, presetDot(), red, withoutPreset(), withPreset(), canSavePreset

### Community 85 - "Ruler Overlay Component"
Cohesion: 0.18
Nodes (10): on(), grid, hl, hw, labelEvery, labels, step, ticks (+2 more)

### Community 86 - "fsStore.svelte.ts"
Cohesion: 0.09
Nodes (16): @tauri-apps/plugin-opener@^2.7.3, folderOrdersStore, pinnedStore, problemsStore, recentStore, JotStore, Store, jotNoteInputs (+8 more)

### Community 88 - "ContextMenu UI Component"
Cohesion: 0.14
Nodes (10): h, left, menu, panel, top, w, ContextMenuState, contextMenuState (+2 more)

### Community 89 - "Selection Z-Order Arrangement"
Cohesion: 0.31
Nodes (3): Arrange, arrange(), blocks

### Community 92 - "Library Draggable Directive"
Cohesion: 0.31
Nodes (7): draggable(), begin(), end(), onCancel(), onDown(), onMove(), onUp()

### Community 99 - "TypeScript Configuration"
Cohesion: 0.29
Nodes (6): compilerOptions, sourceMap, strict, extends, include, $app/tsconfig

### Community 100 - "Color Input and Swatch"
Cohesion: 0.33
Nodes (3): draft, {
    id,
    value = $bindable(),
    onChange,
    label,
    description,
    placeholder,
  }, {
    value = $bindable(),
    onchange,
  }

### Community 105 - "Tauri Default Capabilities"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 107 - "fuzzy.ts"
Cohesion: 0.57
Nodes (5): fold(), fuzzyScore(), isBoundary(), rank(), wordScore()

## Knowledge Gaps
- **87 isolated node(s):** `rednotes-plus`, `File`, `File`, `Folder`, `Cornell` (+82 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 955 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **12 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `create_main_window()` connect `jot_down.rs` to `#lib`?**
  _High betweenness centrality (0.298) - this node is a cross-community bridge._
- **What connects `rednotes-plus`, `File`, `File` to the rest of the system?**
  _87 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Rust Note Data Structs` be split into smaller, more focused modules?**
  _Cohesion score 0.06334841628959276 - nodes in this community are weakly interconnected._
- **Why does `LassoManager` connect `LassoManager Selection Operations` to `lassoHandlers.ts`, `canvasManager.svelte.ts`, `AppShell.svelte`, `image.ts`, `Export Page UI and Modes`, `Lasso Context Menu`, `Editor Toolbar and Presets`, `Editor Workspace Persistence`, `QuickOpen.svelte`, `Block Drawing and Text Overlay`, `app_src_lib_tauri_bindings`, `Selection Z-Order Arrangement`, `canvasBounds.ts`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `PageOverview.svelte` be split into smaller, more focused modules?**
  _Cohesion score 0.05853174603174603 - nodes in this community are weakly interconnected._
- **Why does `CanvasManager` connect `CanvasManager Viewport and Painting` to `present/+page.svelte`, `canvasManager.svelte.ts`, `SVG Paper and Background Rendering`, `image.ts`, `Lasso Context Menu`, `Editor Toolbar and Presets`, `Page Settings and Modal Overlays`, `QuickOpen.svelte`, `Point2D`, `registry.ts`, `Stroke Shape Recognition`, `ViewControls.svelte`, `Ruler Geometry and Snapping`, `LassoManager Selection Operations`, `Editor Workspace Persistence`, `Continuous Scroll Column Layout`, `Dark-Paper Ink Color Adaptation`, `canvasBounds.ts`, `textHandlers.ts`, `TextEditor State and Redraw Scheduler`, `Geometric Figures and Axes`, `Scroll Page Bitmap Cache`, `DatePicker.svelte`, `editor/svg.ts`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **Should `present/+page.svelte` be split into smaller, more focused modules?**
  _Cohesion score 0.09713487071977638 - nodes in this community are weakly interconnected._