import { untrack } from "svelte";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { arrange, type Arrange } from "#lib/editor/arrange.ts";
import { moveBlocksToPage } from "#lib/editor/movePage.ts";
import {
  runSelection,
  selectionFromIds,
  selectionIds,
  type LassoSelection,
} from "#lib/editor/tools/lasso.ts";
import type { Block, CropRect, Point } from "#lib/tauri/bindings.ts";
import { BLOCK_TYPES, type BlockType } from "#lib/editor/lassoFilter.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { DEFAULT_FILL, fillFields, isClosedStroke, TINT_OPACITY, withoutFill, type ShapeFill } from "#lib/editor/fills.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { unionBounds, type ContentBounds, type Point2D } from "#lib/util/canvasBounds.ts";
import {
  blockBounds,
  blockColor,
  cloneBlock,
  mirrorBlock,
  newId,
  recolorBlock,
  scaleBlock,
  transformBlock,
  type ImageBlock,
  type LassoMode,
  type Similarity,
  translateBlock,
} from "../blocks";
import { applyImageCrop } from "../crop";

/** How close (in screen pixels) a press must be to a handle to grab it. */
const HANDLE_HIT_PX = 16;
/** An edge shorter than this on screen has its handle outside the frame,
 *  so it does not crowd the corners'. */
const EDGE_HANDLE_MIN_PX = 4 * HANDLE_HIT_PX;
/** How far outside the frame (screen px) such an edge handle sits. */
const EDGE_OUTSET_PX = 20;

/** Which way a scale handle scales: both axes alike (a corner), or one (an edge). */
export type HandleAxis = "both" | "x" | "y";
export interface ScaleHandle {
  /** Where the handle is drawn and grabbed. */
  at: Point2D;
  /** The point of the frame it moves: `at`, or the edge it sits outside of. */
  edge: Point2D;
  /** The point that stays put: the opposite corner or edge. */
  anchor: Point2D;
  axis: HandleAxis;
}
/** Scaling stops here, so a selection cannot collapse to nothing. */
const MIN_SCALE = 0.05;
/** A press outside the selection that moves less than this (screen px) is a tap. */
const TAP_MOVE_PX = 8;
/** How far below the frame (screen px) the rotate handle sits. Below, as
 *  the selection menu usually sits above (it leaves room, see LassoMenu). */
export const ROTATE_HANDLE_PX = 28;
/** A rotation this close to a multiple of `ROTATE_STEP` snaps to it. */
const ROTATE_SNAP = (3 * Math.PI) / 180;
const ROTATE_STEP = Math.PI / 12; // 15°

/*
 * Every mutation here assigns a *new* `blocks` array to the layer instead of
 * editing the old one in place. The renderer only watches array identity, and
 * history compares arrays, so in-place edits would be invisible to both.
 */
export class LassoManager {
  isSelecting = $state(true);
  points = $state<Point[]>([]);
  /** Always replaced whole, never edited in place; raw, so its blocks
   *  (often thousands of strokes) are not wrapped in proxies again. */
  selection = $state.raw<LassoSelection>();

  constructor() {
    // Clear the selection whenever the active page changes, unless the
    // selection already belongs to the new page (e.g. "Move to page" or
    // undo/redo restoring a selection on that page).
    let lastPageId: string | undefined;
    $effect.root(() => {
      $effect(() => {
        const page = contentManager.page;
        const pageId = page?.id;
        if (pageId === lastPageId) return;
        lastPageId = pageId;
        untrack(() => {
          if (!this.selection) {
            if (this.points.length > 0 || !this.isSelecting) this.reset();
            return;
          }
          const layerIds = new Set(page?.layers.map((l) => l.id) ?? []);
          const belongsHere = Object.keys(this.selection).every((id) => layerIds.has(id));
          if (!belongsHere) this.reset();
        });
      });
    });
  }

  dragOffsetX = $state(0);
  dragOffsetY = $state(0);
  dragStart = $state({ x: 0, y: 0 });

  isDraggingSelection = $state(false);

  selectedLayers = $derived(this.selection ? Object.keys(this.selection) : []);
  boundingBox = $derived(this.getSelectionBoundingBox());
  /** Ids of selected blocks; the canvas skips them and the overlay draws them. */
  selectedIds = $derived(new Set(selectionIds(this.selection)));

  private getSelectionBoundingBox() {
    if (!this.selection) return;

    let acc: ContentBounds | null = null;
    for (const entries of Object.values(this.selection))
      for (const { block } of entries) {
        const b = blockBounds(block);
        if (b) acc = acc ? unionBounds(acc, b) : b;
      }

    if (!acc) return { x: 0, y: 0, width: 0, height: 0 };

    const padding = 4;
    return {
      x: acc.min.x - padding,
      y: acc.min.y - padding,
      width: acc.width + padding * 2,
      height: acc.height + padding * 2,
    };
  }

  updateSelection() {
    this.selection = runSelection(this.points, this.lassoMode, this.lassoTypes);
  }

  /** Replaces each selected block via `fn`, keeping positions and the selection. */
  private mapSelection(fn: (b: Block) => Block) {
    if (!this.selection) return;
    const next: LassoSelection = {};

    for (const layerId of this.selectedLayers) {
      const layer = contentManager.layers.find((l) => l.id === layerId);
      if (!layer) continue;

      const blocks = [...layer.blocks];
      // One pass over the layer, not one search per selected block: a big
      // selection on a full page made dropping it take seconds.
      const indexOf = new Map(blocks.map((b, i) => [b.id, i]));
      next[layerId] = this.selection[layerId].map(({ block }) => {
        const index = indexOf.get(block.id) ?? -1;
        const replaced = fn(block);
        if (index !== -1) blocks[index] = replaced;
        return { index, block: replaced };
      });

      layer.blocks = blocks;
    }

    this.selection = next;
  }

  deleteSelection() {
    tabManager.transact("Delete", () => {
      const ids = this.selectedIds;
      for (const layerId of this.selectedLayers) {
        const layer = contentManager.layers.find((l) => l.id === layerId);
        if (layer) layer.blocks = layer.blocks.filter((b) => !ids.has(b.id));
      }
      this.reset();
    });
  }

  duplicateSelection() {
    if (!this.selection) return;

    tabManager.transact("Duplicate", () => {
      const next: LassoSelection = {};

      for (const layerId of this.selectedLayers) {
        const layer = contentManager.layers.find((l) => l.id === layerId);
        if (!layer) continue;

        const ids = new Set(this.selection![layerId].map((s) => s.block.id));
        let last = -1;
        layer.blocks.forEach((b, i) => {
          if (ids.has(b.id)) last = i;
        });
        if (last === -1) continue;

        // Offset the copies so they are visibly separate from the originals.
        const copies = this.selection![layerId].map((s) =>
          translateBlock(cloneBlock(s.block), 16, 16),
        );
        layer.blocks = [
          ...layer.blocks.slice(0, last + 1),
          ...copies,
          ...layer.blocks.slice(last + 1),
        ];
        next[layerId] = copies.map((block, i) => ({ index: last + 1 + i, block }));
      }

      this.selection = next;
      this.dragOffsetX = 0;
      this.dragOffsetY = 0;
    });

    popupManager.add({ message: "Elements duplicated", type: "success" });
  }

  /** The shared colour of the selection, or `null` if mixed or colourless. */
  get selectionColor(): string | null {
    let color: string | null = null;
    for (const entries of Object.values(this.selection ?? {}))
      for (const { block } of entries) {
        const c = blockColor(block);
        if (c === null) continue;
        if (color === null) color = c;
        else if (c !== color) return null;
      }
    return color;
  }

  /** Whether the selection has a closed shape, which a fill applies to. */
  get canFill(): boolean {
    return Object.values(this.selection ?? {}).some((e) =>
      e.some(({ block }) => block.type === "Stroke" && isClosedStroke(block)),
    );
  }

  /** The fill of the first closed shape in the selection, as a `ShapeFill`. */
  get selectionFill(): ShapeFill {
    for (const entries of Object.values(this.selection ?? {}))
      for (const { block: b } of entries) {
        if (b.type !== "Stroke" || !isClosedStroke(b)) continue;
        if (!b.fill) return { ...DEFAULT_FILL, mode: "none" };
        if (b.fill === b.color && Math.abs((b.fill_opacity ?? 1) - TINT_OPACITY) < 1e-3)
          return { ...DEFAULT_FILL, mode: "tint" };
        return { mode: "custom", color: b.fill, opacity: b.fill_opacity ?? 1 };
      }
    return { ...DEFAULT_FILL };
  }

  /**
   * Fills (or unfills) the closed shapes in the selection. Live while the
   * opacity is dragged: like `previewColor`, the drag is one undo step,
   * which `endRecolor` closes; `commit` ends it at once (a tap).
   */
  fillSelection(f: ShapeFill, commit: boolean) {
    if (!this.selection) return;
    if (!this.#recoloring) {
      this.#recoloring = true;
      tabManager.tab?.history.begin("Change fill");
    }
    this.mapSelection((b) => {
      if (b.type !== "Stroke" || !isClosedStroke(b)) return b;
      const fields = fillFields(f, b.color);
      if (b.fill === fields.fill && b.fill_opacity === fields.fill_opacity) return b;
      return { ...withoutFill(b), ...fields, id: newId() };
    });
    if (commit) this.endRecolor();
  }

  /** Widths of the selected strokes (text and images have none). */
  get strokeWidths(): number[] {
    return Object.values(this.selection ?? {}).flatMap((entries) =>
      entries.flatMap(({ block }) => (block.type === "Stroke" ? [block.thickness] : [])),
    );
  }

  /** The selection as it was when the current width change began. */
  #widthBase?: LassoSelection;

  /**
   * Sets the selected strokes to `factor` times the width they had when the
   * change began (not cumulative, so a slider can go back and forth), keeping
   * mixed widths in proportion. Text and images stay as they are. A drag is
   * one undo step: history opens on the first change and `endWidthChange`
   * closes it.
   */
  scaleWidth(factor: number) {
    if (!this.selection) return;
    if (!this.#widthBase) {
      this.#widthBase = this.selection;
      tabManager.tab?.history.begin("Change width");
    }
    const base = this.#widthBase;
    const next: LassoSelection = {};

    for (const layerId of this.selectedLayers) {
      const layer = contentManager.layers.find((l) => l.id === layerId);
      if (!layer) continue;
      const blocks = [...layer.blocks];
      const indexOf = new Map(blocks.map((b, i) => [b.id, i]));
      next[layerId] = this.selection[layerId].map(({ block }, i) => {
        const original = base[layerId]?.[i]?.block ?? block;
        const replaced =
          original.type === "Stroke"
            ? { ...original, id: newId(), thickness: original.thickness * factor }
            : block;
        const index = indexOf.get(block.id) ?? -1;
        if (index !== -1) blocks[index] = replaced;
        return { index, block: replaced };
      });
      layer.blocks = blocks;
    }
    this.selection = next;
  }

  /** Ends a width change as one undo step. */
  endWidthChange() {
    if (!this.#widthBase) return;
    this.#widthBase = undefined;
    tabManager.tab?.history.commit();
  }

  /** The single selected image block, when exactly one image is selected. */
  get selectedImage(): ImageBlock | undefined {
    const entries = Object.values(this.selection ?? {}).flat();
    if (entries.length !== 1) return undefined;
    const b = entries[0].block;
    return b.type === "Image" ? b : undefined;
  }

  /** Applies (or resets) a non-destructive crop on the single selected image. */
  cropSelectedImage(crop: CropRect | null) {
    if (!this.selectedImage) return;
    tabManager.transact(crop ? "Crop image" : "Reset crop", () => {
      this.mapSelection((b) => (b.type === "Image" ? applyImageCrop(b, crop) : b));
    });
  }

  /** Mirrors the selection horizontally ("x") or vertically ("y") around its centre. */
  mirrorSelection(axis: "x" | "y") {
    const b = this.boundingBox;
    if (!this.selection || !b) return;
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    tabManager.transact(axis === "x" ? "Flip horizontally" : "Flip vertically", () => {
      this.mapSelection((block) => mirrorBlock(block, axis, center));
    });
  }

  /** Changes the drawing order of the selection within its layer(s): one
   *  undo step; the selection stays (see `arrange`). */
  arrangeSelection(how: Arrange) {
    if (!this.selection) return;
    const ids = this.selectedIds;
    tabManager.transact("Arrange", () => {
      for (const layerId of this.selectedLayers) {
        const layer = contentManager.layers.find((l) => l.id === layerId);
        if (layer) layer.blocks = arrange(layer.blocks, ids, how);
      }
      this.selection = selectionFromIds([...ids]) ?? undefined;
    });
  }

  /**
   * Moves the selection to page `to` (an index, or "new" for a new page
   * after this one) at the same position, as one undo step, then shows that
   * page with the moved blocks still selected.
   */
  moveSelectionToPage(to: number | "new") {
    if (!this.selection) return;
    const ids = new Set(this.selectedIds);
    const from = contentManager.currentPage;
    const target = to === "new" ? from + 1 : to;
    let failed: string | undefined;

    tabManager.transact("Move to page", () => {
      let next = contentManager.pages;
      if (to === "new") {
        next = next.slice();
        next.splice(target, 0, contentManager.newPageAfter(from));
      }
      const r = moveBlocksToPage(next, from, target, ids);
      if (!r.ok) {
        failed = r.reason;
        return;
      }
      contentManager.pages = r.pages;
      contentManager.currentPage = target;
      this.reset();
      this.selection = selectionFromIds(r.ids) ?? undefined;
      this.isSelecting = !this.selection;
    });

    if (failed === "no-layer") {
      popupManager.add({ type: "warning", message: `Every layer of page ${target + 1} is locked or hidden.` });
    }
  }

  colorSelection(color: string) {
    this.endRecolor();
    tabManager.transact("Change color", () => {
      this.mapSelection((b) => recolorBlock(b, color));
    });
  }

  #recoloring = false;

  /**
   * Recolours the selection live while a custom colour is being picked. Like
   * `scaleWidth`, the whole pick is one undo step: history opens on the
   * first change and `endRecolor` closes it.
   */
  previewColor(color: string) {
    if (!this.selection) return;
    if (!this.#recoloring) {
      this.#recoloring = true;
      tabManager.tab?.history.begin("Change color");
    }
    this.mapSelection((b) => recolorBlock(b, color));
  }

  endRecolor() {
    if (!this.#recoloring) return;
    this.#recoloring = false;
    tabManager.tab?.history.commit();
  }

  updateDrag() {
    const dx = this.dragOffsetX;
    const dy = this.dragOffsetY;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;

    if (dx === 0 && dy === 0) return;
    this.mapSelection((b) => translateBlock(b, dx, dy));
  }

  reset() {
    this.endWidthChange();
    this.endRecolor();
    this.points = [];
    this.isSelecting = true;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.selection = undefined;
    this.isDraggingSelection = false;
    this.scaling = undefined;
    this.rotating = undefined;
    this.gesture = undefined;
  }

  /*
   * Scaling by a handle: a corner scales proportionally around the opposite
   * corner, an edge stretches one axis around the opposite edge. While the
   * pen moves only `scaling.sx`/`sy` change (the selection canvas and frame
   * preview it with a transform); the blocks are scaled once, on release, as
   * part of the gesture's undo step.
   */
  scaling = $state<{
    anchor: Point2D;
    handle: Point2D;
    axis: HandleAxis;
    sx: number;
    sy: number;
    /** Where the press was relative to `handle`, so grabbing does not jump. */
    grab: Point2D;
  }>();
  /** Whether scaling also changes line widths and font sizes (remembered,
   *  see workspace.ts). Off: they stay as they are. */
  scaleWidths = $state(true);
  /** Whether a block is selected when the loop touches it or only when it
   *  contains all of it (remembered, see workspace.ts). */
  lassoMode = $state<LassoMode>("touch");
  /** The block types a loop selects (remembered, see lassoFilter.ts). */
  lassoTypes = $state<BlockType[]>([...BLOCK_TYPES]);
  /** Two-finger gestures move and scale, but do not rotate (remembered). */
  rotationLock = $state(false);

  /** How far the top and bottom edge handles sit outside the frame (content
   *  units): 0 on a frame wide enough for them to sit on its edges. */
  get #outsetY(): number {
    const b = this.boundingBox;
    return b && b.width * contentManager.zoom < EDGE_HANDLE_MIN_PX ? EDGE_OUTSET_PX / contentManager.zoom : 0;
  }

  /**
   * The scale handles: the four corners, and the middle of each edge. On an
   * edge too short on screen for its handle not to crowd the corners', the
   * handle moves outside the frame.
   */
  get handles(): ScaleHandle[] {
    const b = this.boundingBox;
    if (!b) return [];
    const [x0, y0, x1, y1] = [b.x, b.y, b.x + b.width, b.y + b.height];
    const cx = x0 + b.width / 2;
    const cy = y0 + b.height / 2;
    const corner = (x: number, y: number, ax: number, ay: number): ScaleHandle => ({
      at: { x, y },
      edge: { x, y },
      anchor: { x: ax, y: ay },
      axis: "both",
    });
    const oy = this.#outsetY;
    const ox = b.height * contentManager.zoom < EDGE_HANDLE_MIN_PX ? EDGE_OUTSET_PX / contentManager.zoom : 0;
    return [
      corner(x0, y0, x1, y1),
      corner(x1, y0, x0, y1),
      corner(x1, y1, x0, y0),
      corner(x0, y1, x1, y0),
      { at: { x: cx, y: y0 - oy }, edge: { x: cx, y: y0 }, anchor: { x: cx, y: y1 }, axis: "y" },
      { at: { x: cx, y: y1 + oy }, edge: { x: cx, y: y1 }, anchor: { x: cx, y: y0 }, axis: "y" },
      { at: { x: x1 + ox, y: cy }, edge: { x: x1, y: cy }, anchor: { x: x0, y: cy }, axis: "x" },
      { at: { x: x0 - ox, y: cy }, edge: { x: x0, y: cy }, anchor: { x: x1, y: cy }, axis: "x" },
    ];
  }

  /** Starts scaling if `p` is on a handle (the nearest, if on several). */
  #startScale(p: Point): boolean {
    const reach = HANDLE_HIT_PX / contentManager.zoom;
    let best: ScaleHandle | undefined;
    let bestDist = reach;
    for (const h of this.handles) {
      const d = Math.hypot(p.x - h.at.x, p.y - h.at.y);
      if (d <= bestDist) [best, bestDist] = [h, d];
    }
    if (!best) return false;
    this.scaling = {
      anchor: best.anchor,
      handle: best.edge,
      axis: best.axis,
      sx: 1,
      sy: 1,
      grab: { x: p.x - best.edge.x, y: p.y - best.edge.y },
    };
    return true;
  }

  /**
   * A corner: the pointer's position along the anchor–corner diagonal sets
   * one scale for both axes. An edge: its distance from the opposite edge
   * sets the scale of that axis alone.
   */
  updateScale(pointer: Point) {
    const s = this.scaling;
    if (!s) return;
    const p = { x: pointer.x - s.grab.x, y: pointer.y - s.grab.y };
    const vx = s.handle.x - s.anchor.x;
    const vy = s.handle.y - s.anchor.y;
    if (s.axis === "x") {
      if (vx !== 0) this.scaling = { ...s, sx: Math.max(MIN_SCALE, (p.x - s.anchor.x) / vx) };
      return;
    }
    if (s.axis === "y") {
      if (vy !== 0) this.scaling = { ...s, sy: Math.max(MIN_SCALE, (p.y - s.anchor.y) / vy) };
      return;
    }
    const len2 = vx * vx + vy * vy;
    if (len2 === 0) return;
    const f = Math.max(MIN_SCALE, ((p.x - s.anchor.x) * vx + (p.y - s.anchor.y) * vy) / len2);
    this.scaling = { ...s, sx: f, sy: f };
  }

  /*
   * Rotating by the handle below the frame: the angle the pointer has turned
   * around the selection's centre since the press, snapping to 15° steps
   * when close to one. Previewed as a `gesture` (as a two-finger twist is)
   * and applied on release, in the stroke's undo step. Text and images stay
   * upright (they have no rotation of their own).
   */
  rotating = $state<{ center: Point2D; start: number }>();

  /** How far below the frame the rotate handle sits (screen px): further on
   *  a narrow frame, whose bottom edge handle sits outside it. */
  get rotateOffsetPx(): number {
    return ROTATE_HANDLE_PX + this.#outsetY * contentManager.zoom;
  }

  /** Room the handles take above the frame (screen px), for the menu: half a
   *  handle, or the top edge handle outside a narrow frame. */
  get topHandleRoomPx(): number {
    return this.#outsetY * contentManager.zoom + 8;
  }

  get rotateHandle(): Point2D | undefined {
    const b = this.boundingBox;
    if (!b) return;
    return { x: b.x + b.width / 2, y: b.y + b.height + this.rotateOffsetPx / contentManager.zoom };
  }

  #startRotate(p: Point): boolean {
    const h = this.rotateHandle;
    const b = this.boundingBox;
    if (!h || !b || Math.hypot(p.x - h.x, p.y - h.y) > HANDLE_HIT_PX / contentManager.zoom) return false;
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    this.rotating = { center, start: Math.atan2(p.y - center.y, p.x - center.x) };
    this.gesture = { from: center, to: center, scale: 1, angle: 0 };
    return true;
  }

  updateRotate(p: Point) {
    const r = this.rotating;
    if (!r) return;
    let angle = Math.atan2(p.y - r.center.y, p.x - r.center.x) - r.start;
    const step = Math.round(angle / ROTATE_STEP) * ROTATE_STEP;
    if (Math.abs(angle - step) < ROTATE_SNAP) angle = step;
    this.gesture = { from: r.center, to: r.center, scale: 1, angle };
  }

  commit() {
    if (this.rotating) {
      this.rotating = undefined;
      this.applyGesture();
      return;
    }

    if (this.scaling) {
      const { sx, sy, anchor } = this.scaling;
      this.scaling = undefined;
      const keepWidths = !this.scaleWidths;
      if (Math.abs(sx - 1) > 1e-3 || Math.abs(sy - 1) > 1e-3)
        this.mapSelection((b) => scaleBlock(b, { x: sx, y: sy }, anchor, { keepWidths }));
      return;
    }

    if (this.isDraggingSelection) {
      this.isDraggingSelection = false;
      // "Move from anywhere": a press outside that barely moved was a tap,
      // which deselects as it would without the setting.
      const moved = Math.hypot(this.dragOffsetX, this.dragOffsetY) * contentManager.zoom;
      if (this.#fromOutside && moved < TAP_MOVE_PX) {
        this.#fromOutside = false;
        this.reset();
        return;
      }
      this.#fromOutside = false;
      this.updateDrag();
      return;
    }

    if (!this.isSelecting) return;

    this.updateSelection();

    const hasSelection = this.selectedIds.size > 0;
    this.isSelecting = !hasSelection;
    if (!hasSelection) this.points = [];
  }

  begin(point: Point) {
    if (this.isSelecting) {
      this.points = [point];
    } else if (this.#startRotate(point) || this.#startScale(point)) {
      // A rotate or scale handle (checked first, they are on or outside the frame).
    } else if (this.isInsideSelection(point)) {
      this.isDraggingSelection = true;
      this.dragStart = point;
    } else if (settingsStore.store.transform_anywhere) {
      // Move from anywhere; `commit` turns it back into a deselect if it was a tap.
      this.isDraggingSelection = true;
      this.#fromOutside = true;
      this.dragStart = point;
    } else {
      // A press outside deselects and starts a new loop right away, so the
      // same drag draws it (it used to take a second drag).
      this.reset();
      this.points = [point];
    }
  }

  /** Ends the gesture `begin` started without applying it (see `ToolHandlers.cancel`). */
  cancel() {
    if (this.rotating) {
      this.rotating = undefined;
      this.gesture = undefined;
    }
    this.scaling = undefined;
    this.isDraggingSelection = false;
    this.#fromOutside = false;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    if (this.isSelecting) this.points = [];
  }

  /** The current move began outside the selection (see `commit`). */
  #fromOutside = false;

  /*
   * Touch gestures with "move from anywhere": one finger moves the
   * selection, two fingers move, scale and rotate it. `gesture` is the
   * preview (a CSS transform of the selection canvas and frame), and
   * `applyGesture` writes it into the blocks; the canvas controller calls it
   * whenever the finger count changes and when the fingers lift. The whole
   * touch sequence is one undo step (`beginGestures` / `endGestures`).
   */
  gesture = $state<Similarity>();
  #gestureHistory = false;

  beginGestures() {
    if (this.#gestureHistory) return;
    this.#gestureHistory = true;
    tabManager.tab?.history.begin("Transform");
  }

  applyGesture() {
    const g = this.gesture;
    this.gesture = undefined;
    if (!g) return;
    const still =
      g.from.x === g.to.x && g.from.y === g.to.y && Math.abs(g.scale - 1) < 1e-4 && Math.abs(g.angle) < 1e-4;
    if (still) return;
    const keepWidths = !this.scaleWidths;
    const t = { ...g, scale: Math.max(MIN_SCALE, g.scale) };
    this.mapSelection((b) => transformBlock(b, t, { keepWidths }));
  }

  endGestures() {
    this.applyGesture();
    if (!this.#gestureHistory) return;
    this.#gestureHistory = false;
    tabManager.tab?.history.commit();
  }

  isInsideSelection(p: Point) {
    const b = this.boundingBox;
    if (!b) return false;

    return (
      p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
    );
  }
}

export const lassoManager = new LassoManager();
