import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import type { Block, Point } from "#lib/tauri/bindings.ts";
import {
  boundsFromRect,
  circleIntersectsBounds,
  unionBounds,
  type ContentBounds,
  type Point2D,
} from "#lib/util/canvasBounds.ts";
import { blockBounds, newId, pruneBlockCaches, scaleBlock, type StrokeBlock } from "../blocks";
import {
  ENDLESS_GROW_MARGIN,
  isEndless,
  isFreeInfinite,
  isInfinite,
  pageExtent,
  sheetBounds,
} from "../pageFormats";
import { drawBlock, drawBlocks, type Assets, type InkColor } from "../render/draw";
import { plainBlocks } from "../plain.svelte";
import { inkGeneration, onPaint, requestRedraw } from "../render/scheduler";
import { InkCache, type InkLook } from "../render/inkCache";
import {
  defaultColors,
  defaultSizes,
  TOOL_IDS,
  toolDef,
  type Tool,
} from "../tools/registry";
import { erase, untouched } from "../tools/erase";
import { centerLine } from "../svg";
import { adaptInk, displayPaper, isDarkPaper, type PaperColors } from "../inkColor";
import { dragTransform, recognizeShape, shapePoints, snapLineEnd, type Shape } from "../shapes";
import { figureShapes, type Figure } from "../figures";
import { along, pointOn, type EdgeLine } from "../ruler";
import { rulerManager } from "./rulerManager.svelte";
import { PRESSURE_THINNING } from "../pressure";
import { lassoManager } from "./lassoManager.svelte";
import { loadWorkspace, saveWorkspace } from "./workspace";
import { DEFAULT_FILL, fillFields, fillPathData, isClosedShape, withoutFill, type ShapeFill } from "../fills";
import { textEditor } from "./textEditor.svelte";
import {
  columnBounds,
  columnLayout,
  offsetFrom,
  pageAtPoint,
  pageAtY,
  type Slot,
} from "../scrollLayout";

export type { Tool } from "../tools/registry";

/** A block as the eraser sees it, read once per gesture. */
interface EraseEntry {
  block: Block;
  stroke?: StrokeBlock;
  bounds: ContentBounds | null;
  /** The centre line to cut, filled in when the eraser first gets near. */
  line?: Point[];
}

function eraseEntry(block: Block): EraseEntry {
  const stroke = block.type === "Stroke" ? block : undefined;
  return { block, stroke, bounds: blockBounds(block) };
}

/** Resting the pen this long (ms) at the end of a stroke snaps it to a shape. */
const HOLD_MS = 600;
/** ...as long as it stays within this many screen px. */
const HOLD_RADIUS = 4;
/** Strokes smaller than this on screen (px, bounding-box diagonal) never snap: handwriting. */
const MIN_SHAPE = 32;

/** Screen pixels kept free around a page when fitting it to the view. */
const FIT_MARGIN = 32;
/** Room for a floating bar (toolbar, or the page/zoom controls at the bottom). */
const BAR_MARGIN = 88;
/** More room on the toolbar's side for the tool options bar beside it. */
const OPTIONS_MARGIN = 64;
/** Never zoom past this when fitting a page; huge zoom on a big screen is unpleasant. */
const MAX_FIT_ZOOM = 1.6;
/** Above this many stroke points, handle-scale preview falls back to blitting the cached bitmap. */
const LIVE_SCALE_MAX_POINTS = 5000;
/** The ink is drawn sharp again once the zoom has not changed for this long (ms). */
const ZOOM_SETTLE_MS = 150;
/** How far down an endless page's ink may reach (content units): further than anyone writes. */
const ENDLESS_CLIP_HEIGHT = 1e7;
/** Screen pixels of a fixed page that always stay on screen while panning. */
const KEEP_VISIBLE = 64;

class CanvasManager {
  #tool = $state<Tool>("pen");
  lockTool = $state(false);
  /** When on, stroke width is in page units and grows with zoom (like paper). */
  zoomLock = $state(true);
  /** A tool used only while a pen button is held (the eraser end). */
  heldTool = $state<Tool>();
  /** The tool to go back to after a barrel-button lasso. */
  #returnTo: Tool | undefined;

  /** Selected colour per tool, so pen and highlighter each keep their own. */
  colors = $state(defaultColors());
  /** Per-tool size: stroke width, eraser radius or font size. */
  sizes = $state<Record<Tool, number>>(defaultSizes());

  /** "partial" cuts away what the eraser covers; "stroke" removes whole strokes it touches. */
  eraserMode = $state<"partial" | "stroke">("partial");

  drawing = $state(false);
  points = $state<Point[]>([]);
  /**
   * What is being drawn when it is not free ink: the shape the stroke
   * snapped to when the pen rested (`shape_snap` setting), a line along the
   * ruler, or the shape tool's figure. Each becomes one stroke. A snapped
   * line's end keeps following the pen until it lifts; a snapped closed
   * shape is resized and turned by it (`dragTransform`).
   */
  shapes = $state<Shape[]>();
  /** The figure the shape tool draws. */
  figure = $state<Figure>("rectangle");
  /** How new closed shapes (shape tool and hold-to-snap) are filled (fills.ts). */
  shapeFill = $state<ShapeFill>({ ...DEFAULT_FILL });
  /** A snapped closed shape as recognised, and where the pen was then. */
  #snap: { base: Shape; anchor: Point2D; moved: boolean } | undefined;
  /** Where the shape tool's drag began. */
  #figureFrom: Point2D | undefined;
  /** The ruler edge the stroke being drawn follows, and how far along it it reaches. */
  #edge: { line: EdgeLine; min: number; max: number } | undefined;
  #holdAnchor: Point2D | undefined;
  #holdTimer: ReturnType<typeof setTimeout> | undefined;

  /*
   * While the eraser is down, each touched layer's blocks live here as plain
   * arrays and are painted from here; `finishErasing` assigns them to the
   * note once. Assigning to the note's deep state on every move used to
   * proxy every new piece, snapshot the note and re-render its thumbnail per
   * step, which is what made erasing lag.
   */
  #erasing = new Map<string, { entries: EraseEntry[]; blocks?: Block[] }>();

  width = $state(0);
  height = $state(0);
  /** Height of the zoom/page controls row (`ViewControls`), 12 px above
   *  the bottom edge; overlays keep clear of it. */
  controlsHeight = $state(52);
  /** Screen pixels at the bottom taken by the controls row, with a gap. */
  get bottomInset() {
    return this.controlsHeight + 20;
  }
  layerCtx: Record<string, CanvasRenderingContext2D> = {};

  dpr = $state(typeof window !== "undefined" ? window.devicePixelRatio : 1);

  /** A pen or mouse gesture is in progress on the canvas. */
  gesture = $state(false);

  constructor() {
    onPaint((full) => this.paint(full));

    // Start where the last session left off (see workspace.ts).
    const w = loadWorkspace({ ids: TOOL_IDS, size: (t) => toolDef(t).size });
    if (w.tool) this.#tool = w.tool;
    Object.assign(this.colors, w.colors);
    Object.assign(this.sizes, w.sizes);
    if (w.eraserMode) this.eraserMode = w.eraserMode;
    if (w.zoomLock !== undefined) this.zoomLock = w.zoomLock;
    if (w.scaleWidths !== undefined) lassoManager.scaleWidths = w.scaleWidths;
    if (w.lassoMode) lassoManager.lassoMode = w.lassoMode;
    if (w.lassoTypes) lassoManager.lassoTypes = w.lassoTypes;
    if (w.rotationLock !== undefined) lassoManager.rotationLock = w.rotationLock;
    if (w.figure) this.figure = w.figure;
    if (w.shapeFill) this.shapeFill = w.shapeFill;

    $effect.root(() => {
      $effect(() => {
        const next = {
          // A barrel-button lasso is temporary: remember the tool under it.
          tool: this.#returnTo ?? this.#tool,
          colors: $state.snapshot(this.colors),
          sizes: $state.snapshot(this.sizes),
          eraserMode: this.eraserMode,
          zoomLock: this.zoomLock,
          scaleWidths: lassoManager.scaleWidths,
          lassoMode: lassoManager.lassoMode,
          lassoTypes: $state.snapshot(lassoManager.lassoTypes),
          rotationLock: lassoManager.rotationLock,
          figure: this.figure,
          shapeFill: $state.snapshot(this.shapeFill),
        };
        // Sliders change sizes many times a second; write once they settle.
        const timer = setTimeout(() => saveWorkspace(next), 500);
        return () => clearTimeout(timer);
      });
    });

    // A barrel-button lasso hands back the previous tool once nothing is
    // selected, however the selection ended: Delete in its menu, Escape,
    // undo or a tab switch, not only a tap on the canvas. Checking only after
    // canvas gestures left it in lasso, so the next stroke drew a loop.
    // Never mid-gesture: a tap outside a selection clears it on pen-down.
    $effect.root(() => {
      $effect(() => {
        if (!this.gesture && !lassoManager.selection) this.returnFromTemporaryTool();
      });
    });
  }

  // ---------------------------------------------------------------- rendering

  /**
   * Reads everything that affects the layer canvases, so that calling this
   * inside an `$effect` re-runs it (and schedules one repaint) whenever any of
   * it changes. This replaces calling `redrawStrokes()` by hand after every
   * mutation: forgetting a call is no longer possible.
   *
   * It tracks array identity, not contents, which is why mutations must
   * assign new `blocks` arrays rather than editing them in place.
   */
  watch() {
    for (const l of contentManager.layers) {
      void l.blocks;
      void l.blocks.length;
      void l.visible;
    }
    void contentManager.page.width;
    void contentManager.page.height;
    void contentManager.zoom;
    void contentManager.panX;
    void contentManager.panY;
    void this.width;
    void this.height;
    void this.dpr;
    void lassoManager.selectedIds;
    void textEditor.hiddenId;
    void this.paperShown.background;
    requestRedraw();
  }

  /** The current page's paper as shown (the "Dark pages" setting may darken it). */
  get paperShown(): PaperColors {
    const p = contentManager.page;
    return displayPaper(p.background_color, p.pattern_color, settingsStore.store.dark_pages);
  }

  /** How ink of `color` is shown on the current page (see inkColor.ts). */
  inkShown(color: string): string {
    return adaptInk(color, this.paperShown.background);
  }

  /**
   * The sheet bounds of the current page: fixed rect, grown vertical sheet
   * for an endless page (growing live as strokes reach downward), or `null`
   * for a 2D infinite canvas.
   */
  get sheet(): ContentBounds | null {
    const page = contentManager.page;
    if (!isEndless(page)) return sheetBounds(page);
    let liveBottom = 0;
    if (this.drawing) {
      for (const p of this.points) if (p.y > liveBottom) liveBottom = p.y;
      if (this.shapes) {
        for (const s of this.shapes) {
          for (const p of shapePoints(s)) if (p.y > liveBottom) liveBottom = p.y;
        }
      }
    }
    return sheetBounds(page, ENDLESS_GROW_MARGIN, true, liveBottom);
  }

  /** The visible area in content space. */
  viewBounds(): ContentBounds {
    const tl = this.translateToRelative(0, 0);
    const br = this.translateToRelative(this.width, this.height);
    return boundsFromRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  }

  private paint(full = true) {
    const page = contentManager.page;
    const assets = contentManager.assets;
    const view = this.viewBounds();
    const rawClip = this.sheet;
    // An endless page clips only at its sides and top. (Not at the view's
    // bottom: a clip that moved with the view would redraw the ink bitmaps
    // on every step of a pan.)
    const clip =
      rawClip && isEndless(page)
        ? boundsFromRect(rawClip.min.x, rawClip.min.y, rawClip.width, ENDLESS_CLIP_HEIGHT)
        : rawClip;

    // The eraser only changes ink where it is: unless something else asked
    // for a full repaint this frame, redraw just that area of the layers it
    // touched, so erasing costs the same on a full page as on an empty one.
    const area = full ? undefined : this.#dirty;
    const touched = this.#dirtyLayers;
    this.#dirty = undefined;
    this.#dirtyLayers = new Set();

    const skip = this.#skipSet();
    const paper = this.paperShown.background;
    const ink = (c: string) => adaptInk(c, paper);
    const zoom = contentManager.zoom;
    // On a fixed page, ink past the edge is kept but not shown, like paper.
    const look: InkLook = { zoom, dpr: this.dpr, clip, skip, style: `${paper}|${inkGeneration()}`, darkPaper: isDarkPaper(paper) };
    const at = {
      originX: this.width / 2 + contentManager.panX * zoom,
      originY: this.height / 2 + contentManager.panY * zoom,
      zoom,
      dpr: this.dpr,
    };
    const sharp = this.#sharpen;
    this.#sharpen = false;
    let scaled = false;

    for (const l of page.layers) {
      const ctx = this.layerCtx[l.id];
      if (!ctx) continue;
      if (area && !touched.has(l.id)) continue;
      if (!l.visible) {
        ctx.resetTransform();
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        continue;
      }
      let cache = this.#inkCaches.get(l.id);
      if (!cache) this.#inkCaches.set(l.id, (cache = new InkCache()));
      const blocks = this.#erasing.get(l.id)?.blocks ?? plainBlocks(l.blocks);
      if (cache.paint(ctx, blocks, look, view, at, assets, ink, { area, sharp })) scaled = true;
    }
    // The eraser does not change the selection, and never runs while zooming.
    if (area) return;

    // The selection, on its own canvas above the layers. Dragging moves that
    // canvas with a CSS transform, so a drag repaints nothing. (It used to be
    // one SVG component per selected block, rebuilt on every drop.) Not
    // culled or clipped, so what is dragged in from off screen is there.
    // Cached like a layer, so a large selection does not slow panning down.
    // The cache reaches past the view, so blocks a drag brings in from off
    // screen are there unless they come from far away.
    const sel = this.selectionCtx;
    if (sel) {
      const selected = Object.values(lassoManager.selection ?? {}).flatMap((e) =>
        e.map((s) => s.block),
      );
      if (
        lassoManager.scaling &&
        this.#paintScaledSelection(sel, selected, assets, ink, !!look.darkPaper)
      ) {
        // Live vector preview already painted; skip blitting the unscaled bitmap over it.
      } else {
        const selLook = { ...look, clip: null, skip: this.#hiddenSet() };
        const transform = this.#selectionScaleTransform();
        if (this.#selectionCache.paint(sel, selected, selLook, view, at, assets, ink, { sharp, transform })) scaled = true;
      }
    }
    // Shown scaled while the zoom changes: drawn sharp once it rests.
    if (scaled) {
      clearTimeout(this.#sharpenTimer);
      this.#sharpenTimer = setTimeout(() => {
        this.#sharpen = true;
        requestRedraw();
      }, ZOOM_SETTLE_MS);
    }
  }

  /**
   * Draws the handle-scaled selection as live vectors (matching `scaleBlock`
   * on release) so strokes keep their crisp thickness and text reflows instead
   * of stretching a raster bitmap. Returns false when the selection is too
   * large, letting the caller fall back to blitting the cached bitmap.
   */
  #paintScaledSelection(
    sel: CanvasRenderingContext2D,
    selected: Block[],
    assets: Assets,
    ink: InkColor,
    darkPaper: boolean,
  ): boolean {
    const s = lassoManager.scaling;
    if (!s) return false;
    let points = 0;
    for (const b of selected) {
      if (b.type === "Stroke") points += b.points.length;
      if (points > LIVE_SCALE_MAX_POINTS) return false;
    }
    const hidden = this.#hiddenSet();
    const keepWidths = !lassoManager.scaleWidths;
    sel.resetTransform();
    sel.clearRect(0, 0, sel.canvas.width, sel.canvas.height);
    sel.save();
    this.#toContent(sel);
    for (const b of selected) {
      if (hidden.has(b.id)) continue;
      const scaled = scaleBlock(b, { x: s.sx, y: s.sy }, s.anchor, { keepWidths });
      drawBlock(sel, scaled, assets, ink, darkPaper, true);
    }
    sel.restore();
    return true;
  }

  /** Device-pixel transform for the bitmap-blit fallback during handle scaling. */
  #selectionScaleTransform(): ((ctx: CanvasRenderingContext2D) => void) | undefined {
    const s = lassoManager.scaling;
    if (!s) return undefined;
    const a = this.translateToAbsolute(s.anchor);
    const ax = a.x * this.dpr;
    const ay = a.y * this.dpr;
    return (ctx) => {
      ctx.translate(ax, ay);
      ctx.scale(s.sx, s.sy);
      ctx.translate(-ax, -ay);
    };
  }

  /** Fast-path preview of the selection during handle scaling (no layer redraw). */
  paintSelectionPreview() {
    const sel = this.selectionCtx;
    if (!sel || !lassoManager.selection) return;
    const selected = Object.values(lassoManager.selection).flatMap((e) => e.map((s) => s.block));
    if (lassoManager.scaling) {
      const paper = this.paperShown.background;
      const ink = (c: string) => adaptInk(c, paper);
      if (this.#paintScaledSelection(sel, selected, contentManager.assets, ink, isDarkPaper(paper))) return;
    } else if (!this.#selectionCache.matches(selected)) {
      // Selection already changed (commit): leave the preview on screen until `paint` refreshes the cache.
      return;
    }
    const zoom = contentManager.zoom;
    const at = {
      originX: this.width / 2 + contentManager.panX * zoom,
      originY: this.height / 2 + contentManager.panY * zoom,
      zoom,
      dpr: this.dpr,
    };
    this.#selectionCache.blit(sel, at, this.#selectionScaleTransform());
  }

  /** Sets up a canvas to draw in content coordinates at the current view. */
  #toContent(ctx: CanvasRenderingContext2D) {
    ctx.scale(this.dpr, this.dpr);
    this.#viewTransform(ctx);
  }

  /** From CSS pixels to content coordinates. */
  #viewTransform(ctx: CanvasRenderingContext2D) {
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(contentManager.zoom, contentManager.zoom);
    ctx.translate(contentManager.panX, contentManager.panY);
  }


  /** Each layer's ink as a bitmap, by layer id (see inkCache.ts). */
  #inkCaches = new Map<string, InkCache>();
  /** The next paint draws the ink sharp at the current zoom. */
  #sharpen = false;
  #sharpenTimer: ReturnType<typeof setTimeout> | undefined;

  /*
   * The blocks the layers leave out, as one set that stays the same object
   * while its contents do: the ink bitmaps are drawn anew when it changes.
   */
  #skip: { ids: ReadonlySet<string>; hidden: string | undefined; set: ReadonlySet<string> } | undefined;
  #skipSet(): ReadonlySet<string> {
    const ids = lassoManager.selectedIds;
    const hidden = textEditor.hiddenId;
    if (this.#skip?.ids !== ids || this.#skip.hidden !== hidden) {
      const set = new Set(ids);
      if (hidden) set.add(hidden);
      this.#skip = { ids, hidden, set };
    }
    return this.#skip.set;
  }

  /** The selection canvas's bitmap. */
  #selectionCache = new InkCache();
  #hidden: { id: string | undefined; set: ReadonlySet<string> } | undefined;
  /** The text block being edited, which the selection leaves out (a stable set, like `#skipSet`). */
  #hiddenSet(): ReadonlySet<string> {
    const id = textEditor.hiddenId;
    if (!this.#hidden || this.#hidden.id !== id) this.#hidden = { id, set: new Set(id ? [id] : []) };
    return this.#hidden.set;
  }

  /** Area the eraser changed since the last paint, and on which layers. */
  #dirty: ContentBounds | undefined;
  #dirtyLayers = new Set<string>();

  selectionCtx: CanvasRenderingContext2D | undefined;

  assignSelectionContext = (element: HTMLCanvasElement) => {
    this.selectionCtx = element.getContext("2d") ?? undefined;
    requestRedraw();
    return {
      destroy: () => {
        if (this.selectionCtx?.canvas === element) this.selectionCtx = undefined;
      },
    };
  };

  /** While something is selected with the lasso, the rest of the page fades. */
  get dimmed() {
    return this.#tool === "lasso" && !!lassoManager.selection;
  }

  /**
   * Drops cached outlines/bounds for blocks that no longer exist anywhere:
   * in any page of any open tab. (Scoping this to the active page used to
   * throw away the cache of every other page and tab on each undo.)
   */
  cleanCache() {
    const live = new Set<string>();
    for (const tab of tabManager.tabs)
      for (const page of tab.note.content.pages)
        for (const l of page.layers) for (const b of l.blocks) live.add(b.id);

    pruneBlockCaches(live);
  }

  assignContext(element: HTMLCanvasElement, id: string) {
    const ctx = element.getContext("2d");
    if (ctx) {
      this.layerCtx[id] = ctx;
      requestRedraw();
    }
    return {
      destroy: () => {
        if (this.layerCtx[id]?.canvas === element) {
          delete this.layerCtx[id];
          this.#inkCaches.delete(id);
        }
      },
    };
  }

  // ------------------------------------------------------------ coordinates

  translateToRelative(x: number, y: number, pressure: number = 0.5) {
    x = x - this.width / 2;
    y = y - this.height / 2;

    x = x / contentManager.zoom;
    y = y / contentManager.zoom;

    x = x - contentManager.panX;
    y = y - contentManager.panY;

    return { x, y, pressure };
  }

  translateToAbsolute(p: Point2D): Point2D {
    return {
      x: (p.x + contentManager.panX) * contentManager.zoom + this.width / 2,
      y: (p.y + contentManager.panY) * contentManager.zoom + this.height / 2,
    };
  }

  /** Pans by a screen-pixel delta. */
  panBy(dx: number, dy: number) {
    contentManager.panX += dx / contentManager.zoom;
    contentManager.panY += dy / contentManager.zoom;
    this.clampPan();
  }

  /** Sets the zoom exactly (1 = 100 %), keeping the middle of the view in place. */
  zoomTo(zoom: number) {
    this.zoomAround(this.width / 2, this.height / 2, zoom / contentManager.zoom);
    contentManager.zoom = zoom; // no rounding drift from the multiplication
  }

  zoomAround(x: number, y: number, factor: number) {
    const before = this.translateToRelative(x, y);

    contentManager.zoom *= factor;

    const z = contentManager.zoom;
    contentManager.panX = (x - this.width / 2) / z - before.x;
    contentManager.panY = (y - this.height / 2) / z - before.y;
    this.clampPan();
  }

  // ------------------------------------------------------------ scroll mode

  /** The page column when scroll mode is on (null when off, or when a page is infinite). */
  get column(): Slot[] | null {
    if (!contentManager.scroll) return null;
    return columnLayout(contentManager.pages);
  }

  /** Whether the note can scroll at all: no infinite pages. */
  get canScroll(): boolean {
    return columnLayout(contentManager.pages) !== null;
  }

  /**
   * The page the last scroll switched to. The editor fits a page into view
   * when the page changes, but not for this one: the view was shifted to
   * stay exactly where it was.
   */
  scrolledTo: number | undefined;

  /** Turns scroll mode on or off for this note, fitting the view anew. */
  setScroll(on: boolean) {
    if (on && !this.canScroll) return;
    contentManager.scroll = on;
    this.fitPage();
  }

  /**
   * Makes page `j` current without moving anything on screen: the view
   * shifts by `j`'s offset from the current page. An open text box belongs
   * to the page being left, so it is committed first; `lassoManager` lets go
   * of the selection itself when the page changes.
   */
  switchToPage(j: number) {
    const slots = this.column;
    const cur = contentManager.currentPage;
    if (!slots || j === cur || !slots[j]) return;
    textEditor.commit();
    const d = offsetFrom(slots, cur, j);
    contentManager.panX += d.x;
    contentManager.panY += d.y;
    this.scrolledTo = j;
    contentManager.currentPage = j;
  }

  /** The page under a point of the current page's coordinates, in scroll mode. */
  pageAt(p: Point2D): number | undefined {
    const slots = this.column;
    return slots ? pageAtPoint(slots, contentManager.currentPage, p) : undefined;
  }

  /**
   * In scroll mode the whole column, not one sheet, is kept from going out
   * of sight; and the page under the middle of the view becomes current.
   */
  #clampColumn(slots: Slot[]) {
    const cur = contentManager.currentPage;
    if (!slots[cur]) return;
    const b = columnBounds(slots, cur);
    const z = contentManager.zoom;
    const keep = KEEP_VISIBLE / z;
    const hx = this.width / 2 / z;
    const hy = this.height / 2 / z;
    const cx = clamp(-contentManager.panX, b.left + keep - hx, b.right + hx - keep);
    const cy = clamp(-contentManager.panY, b.top + keep - hy, b.bottom + hy - keep);
    contentManager.panX = -cx;
    contentManager.panY = -cy;
    const j = pageAtY(slots, cur, cy);
    if (j !== cur) this.switchToPage(j);
  }

  /**
   * Keeps a fixed-size or endless vertical page from being panned out of
   * sight. 2D infinite canvases are left alone; "Fit" is the way back there.
   */
  clampPan() {
    if (this.width === 0) return;
    const slots = this.column;
    if (slots) return this.#clampColumn(slots);
    const page = contentManager.page;
    if (isFreeInfinite(page) || this.width === 0) return;
    const sheet = this.sheet;
    if (!sheet) return;

    const z = contentManager.zoom;
    const keep = KEEP_VISIBLE / z;
    const hx = this.width / 2 / z;
    const hy = this.height / 2 / z;

    // The content point at the centre of the screen is (-panX, -panY).
    const cx = clamp(-contentManager.panX, keep - hx, sheet.width + hx - keep);
    const cy = clamp(-contentManager.panY, keep - hy, sheet.height + hy - keep);
    contentManager.panX = -cx;
    contentManager.panY = -cy;
  }

  /**
   * Fits the current page into the view: a tall or endless page is fitted to
   * the width and shown from the top, a wide one is shown whole. A 2D infinite
   * page is fitted to its content (or reset to the origin when empty).
   */
  fitPage() {
    if (this.width === 0 || this.height === 0) return;
    const page = contentManager.page;
    const r = pageExtent(page);

    if (!r || r.width === 0 || r.height === 0) {
      contentManager.zoom = 1;
      contentManager.panX = 0;
      contentManager.panY = 0;
      return;
    }

    const m = this.insets();
    const zoomW = (this.width - m.left - m.right) / r.width;
    const zoomH = (this.height - m.top - m.bottom) / r.height;
    // Scroll mode and endless vertical pages always fit the width and start at the top.
    const tall = !!this.column || isEndless(page) || (!isInfinite(page) && r.height > r.width && zoomW < zoomH * 2);

    const z = tall
      ? Math.min(zoomW, MAX_FIT_ZOOM)
      : Math.min(zoomW, zoomH, isFreeInfinite(page) ? 1 : MAX_FIT_ZOOM);
    // A view narrower than its margins (mid-layout) has no sensible fit;
    // the zoom limit would turn the negative result into 10 %.
    if (!(z > 0)) return;
    contentManager.zoom = z;

    // Centre within the free area, which is off-centre when a bar takes one side.
    // The content point at screen x is: (x - width/2) / zoom - panX.
    contentManager.panX = (m.left - m.right) / 2 / z - (r.min.x + r.width / 2);
    contentManager.panY =
      tall && r.height * z > this.height - m.top - m.bottom
        ? (m.top - this.height / 2) / z - r.min.y
        : (m.top - m.bottom) / 2 / z - (r.min.y + r.height / 2);
  }

  /** Screen space to keep free on each side: the docked toolbar and the view controls. */
  private insets() {
    const dock = settingsStore.store.toolbar_dock;
    const side = (d: typeof dock) => (dock === d ? BAR_MARGIN + OPTIONS_MARGIN : FIT_MARGIN);
    return {
      top: side("top"),
      // The zoom/page controls always sit at the bottom; a bottom toolbar sits above them.
      bottom: dock === "bottom" ? BAR_MARGIN * 2 + OPTIONS_MARGIN : BAR_MARGIN,
      left: side("left"),
      right: side("right"),
    };
  }

  // ------------------------------------------------------------------ tools

  get tool() {
    return this.#tool;
  }

  /** The tool the next input uses: a held pen button wins over the selection. */
  get effectiveTool() {
    return this.heldTool ?? this.#tool;
  }

  /** Switches tools until `returnFromTemporaryTool` decides to switch back. */
  switchTemporarily(tool: Tool) {
    const previous = this.#tool;
    this.tool = tool;
    this.#returnTo = previous;
  }

  /**
   * After each gesture: a lasso picked with the barrel button stays while
   * something is selected (it is dragged with the tip), then hands back to
   * the tool that was in use before.
   */
  returnFromTemporaryTool() {
    if (!this.#returnTo || this.#tool !== "lasso" || lassoManager.selection) return;
    this.tool = this.#returnTo;
  }

  set tool(tool: Tool) {
    if (this.#tool === tool) return;

    // Any explicit choice ends a temporary switch.
    this.#returnTo = undefined;

    tabManager.transact("Switch tool", () => {
      if (this.#tool === "lasso") lassoManager.reset();
      else if (tool === "lasso") lassoManager.isSelecting = true;
      if (this.#tool === "text") textEditor.commit();

      this.#tool = tool;
    });
  }

  /** Colour of the active tool. */
  get color() {
    return this.colors[this.#tool] ?? "#000000";
  }

  set color(c: string) {
    this.colors[this.#tool] = c;
  }

  /** Size of the active tool (stroke width, eraser radius or font size). */
  get size() {
    return this.sizes[this.#tool];
  }

  set size(v: number) {
    this.sizes[this.#tool] = v;
  }

  /** Width of the stroke being drawn, in content units. */
  get thickness() {
    const t = this.sizes[this.effectiveTool];
    return this.zoomLock ? t : t / contentManager.zoom;
  }

  /*
   * The stroke being drawn uses the tool doing the drawing: a highlighter
   * held on the barrel button draws with the highlighter's colour, width and
   * opacity, not the pen's. (`color` and `size` stay with the selected tool:
   * they are what the toolbar shows and changes.)
   */
  /** Colour of the stroke being drawn. */
  get inkColor() {
    return this.colors[this.effectiveTool] ?? "#000000";
  }

  /** Pressure response of the stroke being drawn: the pen's setting; even for the highlighter. */
  get thinning() {
    return this.effectiveTool === "pen" ? PRESSURE_THINNING[settingsStore.store.pen_pressure] : 0;
  }

  get eraserRadius() {
    return this.sizes.eraser;
  }

  get opacity() {
    return toolDef(this.effectiveTool).opacity ?? 1;
  }

  // ------------------------------------------------------------------ input

  addPoint(p: Point) {
    // A stroke starting on or next to the ruler runs along its edge. A ruler
    // line keeps no points, only `shapes`, so both say whether this is the
    // stroke's first point; testing `points` alone found the edge again on
    // every move and shrank the line to a dot.
    if (!this.points.length && !this.shapes) {
      const line = rulerManager.edgeAt(p, this.thickness);
      const t = line && along(line, p);
      this.#edge = line && { line, min: t!, max: t! };
    }
    if (this.#edge) {
      const e = this.#edge;
      const t = along(e.line, p);
      e.min = Math.min(e.min, t);
      e.max = Math.max(e.max, t);
      this.shapes = [{ kind: "line", from: pointOn(e.line, e.min), to: pointOn(e.line, e.max) }];
      return;
    }
    const snap = this.#snap;
    if (snap) {
      const base = snap.base;
      if (base.kind === "line") {
        this.shapes = [{ ...base, to: snapLineEnd(base.from, p) }];
        return;
      }
      // Pen wobble at the moment of snapping should not resize the shape.
      const a = snap.anchor;
      if (!snap.moved && Math.hypot(p.x - a.x, p.y - a.y) * contentManager.zoom <= HOLD_RADIUS) return;
      snap.moved = true;
      this.shapes = [dragTransform(base, a, p)];
      return;
    }
    const last = this.points[this.points.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) this.points.push(p);
    this.#watchHold(p);
  }

  /** Restarts the hold timer whenever the pen moves more than a few pixels. */
  #watchHold(p: Point2D) {
    if (!settingsStore.store.shape_snap) return;
    const a = this.#holdAnchor;
    if (a && Math.hypot(p.x - a.x, p.y - a.y) * contentManager.zoom <= HOLD_RADIUS) return;
    this.#holdAnchor = { x: p.x, y: p.y };
    clearTimeout(this.#holdTimer);
    this.#holdTimer = setTimeout(() => this.#snapToShape(), HOLD_MS);
  }

  #snapToShape() {
    if (!this.drawing || this.shapes) return;
    const pts = $state.snapshot(this.points);
    if (pts.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const q of pts) {
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
    const size = Math.hypot(maxX - minX, maxY - minY);
    if (size * contentManager.zoom < MIN_SHAPE) return;
    const shape = recognizeShape(pts);
    if (!shape) return;
    const last = pts[pts.length - 1];
    this.#snap = { base: shape, anchor: { x: last.x, y: last.y }, moved: false };
    this.shapes = [shape];
  }

  /** Fills of the shape being drawn, for its preview: path data and colour. */
  liveFills(): { d: string; color: string; opacity: number }[] {
    if (!this.shapes || this.shapeFill.mode === "none") return [];
    const f = fillFields(this.shapeFill, this.inkColor);
    if (!f.fill) return [];
    return this.shapes
      .filter(isClosedShape)
      .map((s) => ({ d: fillPathData(shapePoints(s)), color: f.fill!, opacity: f.fill_opacity ?? 1 }));
  }

  /** The strokes being drawn, as points: the free stroke, or each shape's outline. */
  liveStrokes(): Point[][] {
    return this.shapes ? this.shapes.map((s) => shapePoints(s)) : [$state.snapshot(this.points)];
  }

  /** The shape tool goes down: the figure's box starts here. */
  startFigure(p: Point2D) {
    this.drawing = true;
    this.#figureFrom = { x: p.x, y: p.y };
    this.shapes = [];
  }

  dragFigure(p: Point2D) {
    const from = this.#figureFrom;
    if (from) this.shapes = figureShapes(this.figure, from, p, this.thickness);
  }

  eraseAlong(from: Point2D, to: Point2D) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;

    const steps = Math.min(
      128,
      Math.max(
        1,
        Math.ceil(Math.hypot(dx, dy) / Math.max(1, this.eraserRadius / 2)),
      ),
    );

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.eraser({ x: from.x + dx * t, y: from.y + dy * t });
    }
  }

  /**
   * Cuts strokes under the eraser, or removes them whole in "stroke" mode.
   * Text and images are removed with the lasso. The result is kept until
   * `finishErasing` (see `#erasing`).
   */
  eraser(p: Point2D) {
    const r = this.eraserRadius;
    const whole = this.eraserMode === "stroke";
    // Set when a change has no bounds (an empty stroke): repaint everything.
    let fullRepaint = false;

    for (const l of contentManager.layers) {
      if (l.locked || !l.visible) continue;

      // The layer's blocks are read through the note's proxies once per
      // gesture; every later step only touches this plain list.
      let work = this.#erasing.get(l.id);
      if (!work) {
        work = { entries: plainBlocks(l.blocks).map(eraseEntry) };
        this.#erasing.set(l.id, work);
      }

      let changed = false;
      const next: EraseEntry[] = [];
      for (const e of work.entries) {
        const s = e.stroke;
        if (!s) {
          next.push(e);
          continue;
        }
        if (e.bounds && !circleIntersectsBounds(p, r, e.bounds)) {
          next.push(e);
          continue;
        }

        // Cut the line as drawn, not the raw input (see `centerLine`).
        e.line ??= s.smoothed ? s.points : centerLine(s.points, s.thickness);
        const pieces = e.line.length ? erase(e.line, p, r) : [];
        if (untouched(e.line, pieces)) {
          next.push(e);
          continue;
        }

        changed = true;
        // The pieces lie within the stroke's bounds, so those cover the change.
        if (e.bounds) this.#dirty = this.#dirty ? unionBounds(this.#dirty, e.bounds) : e.bounds;
        else fullRepaint = true;
        if (whole) continue;
        for (const points of pieces)
          // An open piece must not fill: the pieces lose the fill.
          next.push(eraseEntry({ ...withoutFill(s), id: newId(), points, smoothed: true }));
      }

      if (changed) {
        work.entries = next;
        work.blocks = next.map((e) => e.block);
        this.#dirtyLayers.add(l.id);
      }
    }
    if (this.#dirtyLayers.size) requestRedraw(!fullRepaint);
  }

  /** Puts what the eraser left into the note, as one change. */
  finishErasing() {
    for (const l of contentManager.layers) {
      const blocks = this.#erasing.get(l.id)?.blocks;
      if (blocks) l.blocks = blocks;
    }
    this.#erasing.clear();
  }

  /** Drops what the eraser did in this gesture; the note never saw it. */
  cancelErasing() {
    for (const id of this.#erasing.keys()) this.#dirtyLayers.add(id);
    this.#erasing.clear();
    requestRedraw();
  }

  /** Forgets the stroke being drawn without adding it. */
  cancelStroke() {
    this.#resetStroke();
  }

  #resetStroke() {
    this.points = [];
    this.shapes = undefined;
    this.#snap = undefined;
    this.#figureFrom = undefined;
    this.#edge = undefined;
    clearTimeout(this.#holdTimer);
    this.#holdAnchor = undefined;
  }

  finishStroke() {
    const points = $state.snapshot(this.points);
    const shapes = $state.snapshot(this.shapes);
    this.#resetStroke();
    // Each shape is its own clean outline, drawn as it is, at an even width.
    const strokes = shapes ? shapes.map((s) => shapePoints(s)) : [points];
    if (!strokes.some((s) => s.length)) return;
    // Closed shapes get the fill of the shape options; lines, arrows and
    // free strokes never do.
    const fills = shapes ? shapes.map((s) => (isClosedShape(s) ? fillFields(this.shapeFill, this.inkColor) : {})) : [{}];

    const layer = contentManager.layers[contentManager.activeLayer];
    if (!layer) return;
    if (layer.locked || !layer.visible) {
      popupManager.add({
        type: "warning",
        message: `"${layer.name}" is ${layer.locked ? "locked" : "hidden"}.`,
      });
      return;
    }

    const base = { color: this.inkColor, thickness: this.thickness, opacity: this.opacity };
    layer.blocks = [
      ...layer.blocks,
      ...strokes
        .map((points, i) => ({ points, fill: fills[i] }))
        .filter((s) => s.points.length)
        .map(
          ({ points, fill }): Block => ({
            type: "Stroke",
            id: newId(),
            ...base,
            ...fill,
            points,
            ...(shapes ? { smoothed: true } : {}),
            // Stored with the stroke, so a later change of the setting keeps it.
            ...(this.thinning && !shapes ? { thinning: this.thinning } : {}),
          }),
        ),
    ];
  }
}

function clamp(v: number, lo: number, hi: number) {
  return lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi);
}

export const canvasManager = new CanvasManager();
