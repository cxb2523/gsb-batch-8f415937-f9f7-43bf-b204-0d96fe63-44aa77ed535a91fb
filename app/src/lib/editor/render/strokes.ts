import type { StrokeBlock } from "../blocks";
import { fillPathData } from "../fills";
import { strokeToPath } from "../svg";

/*
 * Outlining a stroke with perfect-freehand is the expensive part of drawing,
 * so the resulting Path2D is cached by stroke id. Strokes are never mutated in
 * place (an edit mints a new id), so an id's path never goes stale.
 */

const paths = new Map<string, Path2D>();
const fills = new Map<string, Path2D>();

/** The area a filled stroke encloses (its points, closed), cached like the outline. */
export function fillPath(s: StrokeBlock, cache = true): Path2D {
  if (!cache) return new Path2D(fillPathData(s.points));
  let p = fills.get(s.id);
  if (!p) {
    p = new Path2D(fillPathData(s.points));
    fills.set(s.id, p);
  }
  return p;
}

export function strokePath(s: StrokeBlock, cache = true): Path2D {
  if (!cache) return new Path2D(strokeToPath(s));
  let p = paths.get(s.id);
  if (!p) {
    p = new Path2D(strokeToPath(s));
    paths.set(s.id, p);
  }
  return p;
}

/** Drops cached paths whose id is not in `live`. */
export function prunePaths(live: Set<string>) {
  for (const id of paths.keys()) if (!live.has(id)) paths.delete(id);
  for (const id of fills.keys()) if (!live.has(id)) fills.delete(id);
}
