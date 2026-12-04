import type { Block } from "#lib/tauri/bindings.ts";
import { assertNever } from "./blocks";

/*
 * Lassoing a duplicate. Duplicate puts the copy slightly offset on top of
 * the original, and a lasso around it caught both, so the copy could not
 * be selected on its own once deselected. Among the blocks a lasso
 * catches, a block with an identical copy above it (same shape, colour and
 * size, only moved) lying on or right next to it is left out: the copy on
 * top is selected. ("Next to": Duplicate and paste move the copy by 16
 * units both ways, which takes a thin straight line clear of its original.)
 * Only that exact offset (or none) counts: identical small strokes a user
 * drew or pasted near each other (dots, dashes, ticks) are all selected.
 * Nothing else changes: different blocks overlapping (text on an image)
 * are all selected, and a copy moved away from its original is selected
 * together with it.
 */

/** The offset Duplicate and paste give a copy (content units, both axes). */
const COPY_OFFSET = 16;

/** Coordinates are compared to this precision (moving adds float noise). */
const round = (v: number) => Math.round(v * 100) / 100;

/** Keys already built, by block object: a stroke's key spells out every point. */
const keys = new WeakMap<Block, string>();

/** What a block looks like, independent of where it is. */
export function shapeKey(b: Block): string {
  let k = keys.get(b);
  if (k === undefined) {
    k = computeShapeKey(b);
    keys.set(b, k);
  }
  return k;
}

function computeShapeKey(b: Block): string {
  switch (b.type) {
    case "Stroke": {
      const o = b.points[0] ?? { x: 0, y: 0 };
      const rel = b.points.map((p) => `${round(p.x - o.x)},${round(p.y - o.y)},${round(p.pressure)}`).join(";");
      return `S|${b.color}|${round(b.thickness)}|${b.opacity}|${b.thinning ?? 0}|${!!b.smoothed}|${b.fill ?? ""}|${b.fill_opacity ?? ""}|${rel}`;
    }
    case "Text":
      return `T|${b.color}|${round(b.font_size)}|${round(b.width)}|${round(b.rotation ?? 0)}|${b.text}`;
    case "Image": {
      const c = b.crop;
      const cropKey = c ? `${round(c.x)},${round(c.y)},${round(c.width)},${round(c.height)}` : "";
      return `I|${b.asset}|${round(b.width)}|${round(b.height)}|${round(b.rotation ?? 0)}|${!!b.flip_x}|${!!b.flip_y}|${cropKey}`;
    }
    default:
      return assertNever(b);
  }
}

/** Where a block is: its first point, or its corner. */
function origin(b: Block): { x: number; y: number } {
  switch (b.type) {
    case "Stroke":
      return b.points[0] ?? { x: 0, y: 0 };
    case "Text":
    case "Image":
      return { x: b.x, y: b.y };
    default:
      return assertNever(b);
  }
}

/** Whether `top` lies where Duplicate or paste would put a copy of `below`. */
function isCopyOffset(below: Block, top: Block): boolean {
  const a = origin(below);
  const b = origin(top);
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const near = (v: number, to: number) => Math.abs(v - to) < 0.5;
  return (near(dx, 0) && near(dy, 0)) || (near(dx, COPY_OFFSET) && near(dy, COPY_OFFSET));
}

/**
 * Cheap pre-filter key so blocks with no possible match never serialize all
 * points. Everything in it is part of `shapeKey` too, so blocks with the
 * same shape key always share it.
 */
function coarseKey(b: Block): string {
  switch (b.type) {
    case "Stroke": {
      const o = b.points[0] ?? { x: 0, y: 0 };
      const e = b.points[b.points.length - 1] ?? o;
      return `S|${b.color}|${round(b.thickness)}|${b.points.length}|${round(e.x - o.x)},${round(e.y - o.y)}`;
    }
    case "Text":
      return `T|${b.color}|${b.text.length}`;
    case "Image":
      return `I|${b.asset}`;
    default:
      return assertNever(b);
  }
}

/**
 * Drops the entries that have an identical, overlapping copy above them
 * (a higher `index` in the same layer). Order is kept.
 */
export function withoutCoveredCopies<T extends { index: number; block: Block }>(entries: T[]): T[] {
  if (entries.length < 2) return entries;
  const counts = new Map<string, number>();
  for (const e of entries) {
    const k = coarseKey(e.block);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const above = new Map<string, Block[]>();
  const covered = new Set<T>();
  // From the top down: each block is checked against the copies above it.
  for (const e of [...entries].sort((a, b) => b.index - a.index)) {
    if ((counts.get(coarseKey(e.block)) ?? 0) < 2) continue;
    const key = shapeKey(e.block);
    const same = above.get(key);
    if (same?.some((c) => isCopyOffset(e.block, c))) covered.add(e);
    above.set(key, [...(same ?? []), e.block]);
  }
  return covered.size ? entries.filter((e) => !covered.has(e)) : entries;
}
