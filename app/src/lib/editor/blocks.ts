import type { Block, Page, Point } from "#lib/tauri/bindings.ts";
import {
  boundsIntersect,
  getStrokeBounds,
  type ContentBounds,
  type Point2D,
} from "#lib/util/canvasBounds.ts";
import {
  edgesNear,
  isPointInPolygon,
  polylineCrossesPolygon,
  polylineCrossesSegments,
  polylineNearSegments,
} from "#lib/util/geometry.ts";
import { prunePaths } from "./render/strokes";
import { prunePlain } from "./plain.svelte";
import { layoutText } from "./text";

/*
 * Every block-type-specific decision lives here, behind an exhaustive
 * `switch (b.type)`. Adding a variant to `Block` in Rust makes each of these
 * fail to compile (via `assertNever`) until it is handled, instead of
 * silently falling through somewhere in the editor.
 *
 * Invariant (relied on by history and the render caches): blocks are never
 * mutated in place. Every content change returns a new block with a new id.
 */

export type StrokeBlock = Extract<Block, { type: "Stroke" }>;
export type TextBlock = Extract<Block, { type: "Text" }>;
export type ImageBlock = Extract<Block, { type: "Image" }>;

export function assertNever(x: never): never {
  throw new Error(`Unhandled block: ${JSON.stringify(x)}`);
}

export const isStroke = (b: Block): b is StrokeBlock => b.type === "Stroke";

export function newId() {
  return crypto.randomUUID();
}

// Bounds by block id. Safe because a block's content never changes under the
// same id. Hit by culling on every frame and by the eraser on every move.
const boundsCache = new Map<string, ContentBounds | null>();

/** Axis-aligned bounds in content space, or `null` for an empty block. */
export function blockBounds(b: Block): ContentBounds | null {
  let r = boundsCache.get(b.id);
  if (r === undefined) {
    r = computeBounds(b);
    boundsCache.set(b.id, r);
  }
  return r;
}

/** Forgets cached geometry for every block id not in `live`. */
export function pruneBlockCaches(live: Set<string>) {
  for (const id of boundsCache.keys()) if (!live.has(id)) boundsCache.delete(id);
  prunePaths(live);
  prunePlain(live);
}

/** Forgets cached text bounds, e.g. once the real font has loaded. */
export function clearTextBounds() {
  boundsCache.clear();
}

/** The attachment a block shows, if any (a key into `NoteData.assets`). */
export function blockAsset(b: Block): string | null {
  switch (b.type) {
    case "Image":
      return b.asset;
    case "Stroke":
    case "Text":
      return null;
    default:
      return assertNever(b);
  }
}

/**
 * Every attachment the pages refer to: PDF backgrounds and image blocks.
 * Mirrors `NoteData::used_assets` in Rust, which decides what a save keeps.
 */
export function usedAssets(pages: Page[]): Set<string> {
  const used = new Set<string>();
  for (const page of pages) {
    if (page.background_asset) used.add(page.background_asset);
    for (const layer of page.layers)
      for (const b of layer.blocks) {
        const a = blockAsset(b);
        if (a) used.add(a);
      }
  }
  return used;
}

/** Normalizes an angle in radians into `(-π, π]`; returns `undefined` near 0. */
export function normalizeRotation(angle: number): number | undefined {
  let a = ((angle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  if (a <= -Math.PI) a += 2 * Math.PI;
  return Math.abs(a) < 1e-4 ? undefined : a;
}

/** The 4 corners of `(x, y, w, h)` rotated clockwise by `rotation` around its centre. */
export function rotatedCorners(
  x: number,
  y: number,
  w: number,
  h: number,
  rotation?: number | null,
): [Point2D, Point2D, Point2D, Point2D] {
  if (!rotation) {
    return [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ];
  }
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hw = w / 2;
  const hh = h / 2;
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  const pt = (dx: number, dy: number): Point2D => ({
    x: cx + dx * c - dy * s,
    y: cy + dx * s + dy * c,
  });
  return [pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh)];
}

function boundsOfPoints(pts: Point2D[]): ContentBounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return rect(minX, minY, maxX - minX, maxY - minY);
}

function computeBounds(b: Block): ContentBounds | null {
  switch (b.type) {
    case "Stroke":
      return getStrokeBounds(b);
    case "Text": {
      const { height } = layoutText(b.text, b.width, b.font_size);
      return b.rotation
        ? boundsOfPoints(rotatedCorners(b.x, b.y, b.width, height, b.rotation))
        : rect(b.x, b.y, b.width, height);
    }
    case "Image":
      return b.rotation
        ? boundsOfPoints(rotatedCorners(b.x, b.y, b.width, b.height, b.rotation))
        : rect(b.x, b.y, b.width, b.height);
    default:
      return assertNever(b);
  }
}

/** Returns a moved copy with a fresh id. */
export function translateBlock(b: Block, dx: number, dy: number): Block {
  switch (b.type) {
    case "Stroke":
      return {
        ...b,
        id: newId(),
        points: b.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
      };
    case "Text":
    case "Image":
      return { ...b, id: newId(), x: b.x + dx, y: b.y + dy };
    default:
      return assertNever(b);
  }
}

/** A deep-enough copy with a fresh id, for duplicate/paste. */
export function cloneBlock(b: Block): Block {
  return translateBlock(b, 0, 0);
}

/**
 * Scales a block by `s` around `anchor` (the corner that stays put).
 * By default ink gets thicker or thinner with it and text changes its font
 * size, so the result looks like a zoomed copy. With `keepWidths`, strokes
 * keep their line width and text its font size: only positions, lengths
 * and the wrap width change. Images are resized either way.
 *
 * `s` may also be a separate factor per axis (an edge handle stretches one).
 * A stretch always keeps widths and font sizes: there is no one factor for
 * them, and a line made longer should not get thicker.
 */
export function scaleBlock(
  b: Block,
  s: number | Point2D,
  anchor: Point2D,
  { keepWidths = false }: { keepWidths?: boolean } = {},
): Block {
  const k = typeof s === "number" ? { x: s, y: s } : s;
  const w = keepWidths || k.x !== k.y ? 1 : k.x;
  const sx = (x: number) => anchor.x + (x - anchor.x) * k.x;
  const sy = (y: number) => anchor.y + (y - anchor.y) * k.y;
  switch (b.type) {
    case "Stroke":
      return {
        ...b,
        id: newId(),
        thickness: b.thickness * w,
        points: b.points.map((p) => ({ ...p, x: sx(p.x), y: sy(p.y) })),
      };
    case "Text":
      return {
        ...b,
        id: newId(),
        x: sx(b.x),
        y: sy(b.y),
        width: b.width * k.x,
        font_size: b.font_size * w,
      };
    case "Image": {
      const r = b.rotation ?? 0;
      const lk =
        r && k.x !== k.y
          ? {
              x: Math.hypot(k.x * Math.cos(r), k.y * Math.sin(r)),
              y: Math.hypot(k.x * Math.sin(r), k.y * Math.cos(r)),
            }
          : k;
      const nw = b.width * lk.x;
      const nh = b.height * lk.y;
      const ncx = sx(b.x + b.width / 2);
      const ncy = sy(b.y + b.height / 2);
      return {
        ...b,
        id: newId(),
        x: ncx - nw / 2,
        y: ncy - nh / 2,
        width: nw,
        height: nh,
      };
    }
    default:
      return assertNever(b);
  }
}

/**
 * Moving, scaling and rotating in one: `from` goes to `to`, and everything
 * else turns by `angle` (radians) and scales by `scale` around it. A drag
 * is `scale` 1 and `angle` 0; a two-finger pinch sets all four.
 */
export interface Similarity {
  from: Point2D;
  to: Point2D;
  scale: number;
  angle: number;
}

export function mapPoint(t: Similarity, p: Point2D): Point2D {
  const dx = p.x - t.from.x;
  const dy = p.y - t.from.y;
  const c = Math.cos(t.angle) * t.scale;
  const s = Math.sin(t.angle) * t.scale;
  return { x: t.to.x + c * dx - s * dy, y: t.to.y + s * dx + c * dy };
}

/**
 * Applies a `Similarity` to a block. Ink points are mapped directly; text and
 * images map their centre, scale their size, and accumulate `t.angle` into
 * their stored `rotation`. Line widths and font sizes scale too unless
 * `keepWidths` (as in `scaleBlock`).
 */
export function transformBlock(
  b: Block,
  t: Similarity,
  { keepWidths = false }: { keepWidths?: boolean } = {},
): Block {
  const w = keepWidths ? 1 : t.scale;
  switch (b.type) {
    case "Stroke":
      return {
        ...b,
        id: newId(),
        thickness: b.thickness * w,
        points: b.points.map((p) => ({ ...p, ...mapPoint(t, p) })),
      };
    case "Text": {
      const h0 = layoutText(b.text, b.width, b.font_size).height;
      const c = mapPoint(t, { x: b.x + b.width / 2, y: b.y + h0 / 2 });
      const width = b.width * t.scale;
      const font_size = b.font_size * w;
      const h1 = layoutText(b.text, width, font_size).height;
      const rotation = normalizeRotation((b.rotation ?? 0) + t.angle);
      const out: TextBlock = {
        ...b,
        id: newId(),
        x: c.x - width / 2,
        y: c.y - h1 / 2,
        width,
        font_size,
      };
      if (rotation !== undefined) out.rotation = rotation;
      else delete out.rotation;
      return out;
    }
    case "Image": {
      const c = mapPoint(t, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
      const width = b.width * t.scale;
      const height = b.height * t.scale;
      const rotation = normalizeRotation((b.rotation ?? 0) + t.angle);
      const out: ImageBlock = {
        ...b,
        id: newId(),
        x: c.x - width / 2,
        y: c.y - height / 2,
        width,
        height,
      };
      if (rotation !== undefined) out.rotation = rotation;
      else delete out.rotation;
      return out;
    }
    default:
      return assertNever(b);
  }
}

/**
 * Mirrors a block horizontally (`"x"`, left-to-right across `center.x`) or
 * vertically (`"y"`, top-to-bottom across `center.y`). Ink points reflect
 * exactly; images mirror both position, rotation and pixels (`flip_x`/`flip_y`);
 * text mirrors its position and tilt angle while keeping letters readable.
 */
export function mirrorBlock(b: Block, axis: "x" | "y", center: Point2D): Block {
  const mx = (x: number) => 2 * center.x - x;
  const my = (y: number) => 2 * center.y - y;
  switch (b.type) {
    case "Stroke":
      return {
        ...b,
        id: newId(),
        points: b.points.map((p) =>
          axis === "x" ? { ...p, x: mx(p.x) } : { ...p, y: my(p.y) },
        ),
      };
    case "Text": {
      const h = layoutText(b.text, b.width, b.font_size).height;
      const cx = b.x + b.width / 2;
      const cy = b.y + h / 2;
      const ncx = axis === "x" ? mx(cx) : cx;
      const ncy = axis === "y" ? my(cy) : cy;
      const rotation = normalizeRotation(-(b.rotation ?? 0));
      const out: TextBlock = { ...b, id: newId(), x: ncx - b.width / 2, y: ncy - h / 2 };
      if (rotation !== undefined) out.rotation = rotation;
      else delete out.rotation;
      return out;
    }
    case "Image": {
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const ncx = axis === "x" ? mx(cx) : cx;
      const ncy = axis === "y" ? my(cy) : cy;
      const rotation = normalizeRotation(-(b.rotation ?? 0));
      const flipX = axis === "x" ? !b.flip_x : !!b.flip_x;
      const flipY = axis === "y" ? !b.flip_y : !!b.flip_y;
      const out: ImageBlock = { ...b, id: newId(), x: ncx - b.width / 2, y: ncy - b.height / 2 };
      if (rotation !== undefined) out.rotation = rotation;
      else delete out.rotation;
      if (flipX) out.flip_x = true;
      else delete out.flip_x;
      if (flipY) out.flip_y = true;
      else delete out.flip_y;
      return out;
    }
    default:
      return assertNever(b);
  }
}

/** The block's colour, or `null` if it has none (images). */
export function blockColor(b: Block): string | null {
  switch (b.type) {
    case "Stroke":
    case "Text":
      return b.color;
    case "Image":
      return null;
    default:
      return assertNever(b);
  }
}

/** Returns a recoloured copy, or the same block if colour does not apply. */
export function recolorBlock(b: Block, color: string): Block {
  switch (b.type) {
    case "Stroke":
      // A tint (fill in the ink's colour) follows the ink.
      if (b.color === color) return b;
      return { ...b, id: newId(), color, ...(b.fill === b.color ? { fill: color } : {}) };
    case "Text":
      return b.color === color ? b : { ...b, id: newId(), color };
    case "Image":
      return b;
    default:
      return assertNever(b);
  }
}

/** Whether a closed lasso polygon selects this block. */
/**
 * How the lasso decides: "touch" selects a block as soon as any part of it
 * is inside the loop; "contain" only when all of it is (e.g. text written
 * over an image, without the image).
 */
export type LassoMode = "touch" | "contain";

export function blockInPolygon(b: Block, polygon: Point[], mode: LassoMode = "touch"): boolean {
  const inside = (p: Point2D) => isPointInPolygon(p, polygon);
  switch (b.type) {
    // Points and segments: a ruler line or a shape edge has few points,
    // so a lasso across the middle of it contains none of them.
    // A filled shape is also hit by a loop drawn inside its area.
    case "Stroke": {
      // The loop's edges that come near the stroke. With none, the loop
      // cannot cross it and is not inside its box: the stroke lies wholly
      // inside or wholly outside, and one point tells which. Most strokes
      // on a page are like that, and testing every point against every
      // edge of a long loop was the slow part.
      const bounds = blockBounds(b);
      if (!bounds) return false;
      const near = edgesNear(polygon, bounds);
      if (near.length === 0) return inside(b.points[0]);
      return mode === "contain"
        ? b.points.every(inside) && !polylineCrossesSegments(b.points, near)
        : b.points.some(inside) ||
            polylineNearSegments(b.points, near, b.thickness / 2) ||
            (!!b.fill && polygon.length > 0 && isPointInPolygon(polygon[0], b.points));
    }
    case "Text":
    case "Image": {
      // Contain: all four corners inside, and the loop does not cut across
      // the box. Touch: a corner inside, the loop crossing an edge, or the
      // whole loop drawn inside the (possibly rotated) box.
      const h = b.type === "Image" ? b.height : layoutText(b.text, b.width, b.font_size).height;
      const corners = rotatedCorners(b.x, b.y, b.width, h, b.rotation);
      const outline: Point2D[] = [...corners, corners[0]];
      if (mode === "contain") return corners.every(inside) && !polylineCrossesPolygon(outline, polygon);
      return (
        corners.some(inside) ||
        polylineCrossesPolygon(outline, polygon) ||
        (polygon.length > 0 && isPointInPolygon(polygon[0], corners))
      );
    }
    default:
      return assertNever(b);
  }
}

/** Whether the block is (at least partly) inside a visible rect. */
export function blockVisibleIn(b: Block, view: ContentBounds): boolean {
  const bounds = blockBounds(b);
  return !!bounds && boundsIntersect(bounds, view);
}

function rect(x: number, y: number, w: number, h: number): ContentBounds {
  return {
    min: { x, y },
    max: { x: x + w, y: y + h },
    width: w,
    height: h,
  };
}
