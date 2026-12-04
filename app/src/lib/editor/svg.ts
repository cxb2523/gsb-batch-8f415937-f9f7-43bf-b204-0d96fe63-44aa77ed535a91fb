import type { Point, Stroke } from "#lib/tauri/bindings.ts";
import { denoise } from "./denoise";
import getStroke, {
  getStrokeOutlinePoints,
  getStrokePoints,
  type StrokeOptions,
  type StrokePoint,
} from "perfect-freehand";

export function getSvgPathFromStroke(stroke: [number, number][]) {
  if (!stroke.length) return "";

  // Taken from https://github.com/steveruizok/perfect-freehand/blob/main/tutorial/script.md#smoothing
  const d = stroke
    .reduce(
      (acc, [x0, y0], i, arr) => {
        const [x1, y1] = arr[(i + 1) % arr.length];
        acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
        return acc;
      },
      ["M", ...stroke[0], "Q"],
    )
    .concat("Z")
    .join(" ");

  return d;
}

/**
 * One set of options, so the eraser cuts the line the renderer draws.
 *
 * `thinning` is how much pressure changes the width (`Stroke.thinning`).
 * `simulatePressure` is off: perfect-freehand would otherwise ignore the
 * pen's real pressure and fake one from drawing speed. A mouse reports a
 * constant 0.5, which is the nominal width, so mouse strokes stay even.
 * `smoothing` 0.5 (perfect-freehand's default; it was 0.25) keeps the
 * outline from tracing every remaining wobble.
 */
function strokeOptions(size: number, drawing: boolean, thinning = 0): StrokeOptions {
  return {
    size,
    thinning,
    simulatePressure: false,
    last: !drawing,
    smoothing: 0.5,
    streamline: 0.25,
  };
}

function pathFromLine(points: Point[], t: number, drawing: boolean, thinning: number): string {
  return getSvgPathFromStroke(getStroke(points, strokeOptions(t, drawing, thinning)));
}

/**
 * Outline of raw input (a stroke as drawn, or the one being drawn), after
 * removing the pixel staircase from it (`denoise`).
 */
export function inputToPath(
  inputPoints: Point[],
  t: number,
  drawing: boolean,
  thinning = 0,
): string {
  return pathFromLine(denoise(inputPoints), t, drawing, thinning);
}

/*
 * The denoised line of a stored stroke, cached by stroke id: outlining is
 * the expensive part of drawing, and the canvas, thumbnails and every export
 * must all see the same line. Strokes are never mutated under the same id
 * (an edit mints a new one), so a cached line never goes stale; `pruneDrawn`
 * forgets the strokes that no longer exist.
 */
const drawn = new Map<string, Point[]>();

/**
 * The points a stroke is drawn from: the stored centre line for a `smoothed`
 * stroke, the denoised input otherwise. Fill and outline both use these, so
 * they cannot drift apart.
 */
export function drawnPoints(s: Stroke): Point[] {
  if (s.smoothed) return s.points;
  let p = drawn.get(s.id);
  if (!p) {
    p = denoise(s.points);
    drawn.set(s.id, p);
  }
  return p;
}

/** Forgets cached lines whose stroke id is not in `live`. */
export function pruneDrawn(live: Set<string>) {
  for (const id of drawn.keys()) if (!live.has(id)) drawn.delete(id);
}

/**
 * The centre line perfect-freehand draws for raw input: streamlined, with
 * the first stroke-width of jitter skipped. Erasing cuts this line, and the
 * pieces are drawn from it as they are (`smoothed`), so they stay exactly
 * where the ink was.
 */
export function centerLine(points: Point[], size: number): Point[] {
  // Denoised like `inputToPath`, or cut pieces would not match the drawn ink.
  return getStrokePoints(denoise(points), strokeOptions(size, false)).map((s) => ({
    x: s.point[0],
    y: s.point[1],
    pressure: s.pressure,
  }));
}

/** perfect-freehand's per-point data for a centre line, without smoothing it again. */
function asStrokePoints(points: Point[]): StrokePoint[] {
  const out: StrokePoint[] = [];
  let runningLength = 0;
  for (const p of points) {
    const prev = out[out.length - 1];
    const point: [number, number] = [p.x, p.y];
    if (!prev) {
      out.push({ point, pressure: p.pressure, vector: [1, 1], distance: 0, runningLength: 0 });
      continue;
    }
    const dx = prev.point[0] - p.x;
    const dy = prev.point[1] - p.y;
    const distance = Math.hypot(dx, dy);
    if (distance === 0) continue;
    runningLength += distance;
    out.push({ point, pressure: p.pressure, vector: [dx / distance, dy / distance], distance, runningLength });
  }
  // Like getStrokePoints: the first point faces the same way as the second.
  if (out.length > 1) out[0].vector = out[1].vector;
  return out;
}

/**
 * Outline of points that are already the centre line (eraser pieces,
 * shapes), drawn as they are: no denoising or streamlining that would
 * round a shape's corners.
 */
export function smoothedToPath(points: Point[], t: number, thinning = 0): string {
  return getSvgPathFromStroke(getStrokeOutlinePoints(asStrokePoints(points), strokeOptions(t, false, thinning)));
}

/** SVG path of a committed stroke. */
export function strokeToPath(s: Stroke): string {
  const thinning = s.thinning ?? 0;
  if (!s.smoothed) return pathFromLine(drawnPoints(s), s.thickness, false, thinning);
  return smoothedToPath(s.points, s.thickness, thinning);
}
