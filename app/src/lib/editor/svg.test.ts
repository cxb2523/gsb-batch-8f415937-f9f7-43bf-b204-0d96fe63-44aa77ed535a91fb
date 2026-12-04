import { describe, expect, it } from "vitest";
import type { Point, Stroke } from "#lib/tauri/bindings.ts";
import { centerLine, drawnPoints, inputToPath, pruneDrawn, strokeToPath } from "./svg";
import { formatSize } from "#lib/util/format.ts";

// A curvy, unevenly sampled stroke, like fast handwriting.
const raw: Point[] = Array.from({ length: 40 }, (_, i) => ({
  x: i * 7 + (i % 3) * 2,
  y: Math.sin(i / 3) * 30,
  pressure: 0.5,
}));

// A gentle arc sampled the way the pen arrives on a 150 % screen: rounded to
// whole device pixels (2/3 CSS px), which makes a one-pixel staircase.
const Q = 2 / 3;
const staircase: Point[] = Array.from({ length: 80 }, (_, i) => {
  const t = i / 79;
  return {
    x: Math.round((t * 60) / Q) * Q,
    y: Math.round((Math.sin(t * Math.PI) * 15) / Q) * Q,
    pressure: 0.5,
  };
});

/** Median change of direction per point, in degrees. */
function medianTurn(p: Point[]): number {
  const turns: number[] = [];
  for (let i = 1; i < p.length - 1; i++) {
    const a = Math.atan2(p[i].y - p[i - 1].y, p[i].x - p[i - 1].x);
    const b = Math.atan2(p[i + 1].y - p[i].y, p[i + 1].x - p[i].x);
    let d = Math.abs(b - a);
    if (d > Math.PI) d = 2 * Math.PI - d;
    turns.push((d * 180) / Math.PI);
  }
  turns.sort((x, y) => x - y);
  return turns[Math.floor(turns.length / 2)];
}

const stroke = (points: Point[], smoothed: boolean, id = "s"): Stroke => ({
  id,
  points,
  color: "#000",
  thickness: 4,
  opacity: 1,
  smoothed,
});

describe("pressure", () => {
  it("leaves a mouse stroke (constant 0.5) exactly as wide as without it", () => {
    expect(inputToPath(raw, 4, false, 0.65)).toBe(inputToPath(raw, 4, false, 0));
  });

  it("changes a pen stroke's outline when the pressure varies", () => {
    const pressed = raw.map((p, i) => ({ ...p, pressure: i < 20 ? 0.15 : 0.95 }));
    expect(inputToPath(pressed, 4, false, 0.65)).not.toBe(inputToPath(pressed, 4, false, 0));
  });
});

describe("formatSize", () => {
  it("shows whole sizes plainly and half sizes with one decimal", () => {
    expect(formatSize(4)).toBe("4");
    expect(formatSize(2.5)).toBe("2.5");
  });
});

describe("smoothed strokes", () => {
  it("draw their centre line exactly like the raw input", () => {
    const line = centerLine(raw, 4);
    expect(strokeToPath(stroke(line, true))).toBe(inputToPath(raw, 4, false));
  });

  it("keep their outline with pressure, too", () => {
    const pressed = raw.map((p, i) => ({ ...p, pressure: 0.2 + 0.6 * Math.sin(i / 8) ** 2 }));
    const line = centerLine(pressed, 4);
    expect(strokeToPath({ ...stroke(line, true), thinning: 0.65 })).toBe(
      inputToPath(pressed, 4, false, 0.65),
    );
  });

  it("are not smoothed again (a piece keeps its points)", () => {
    const line = centerLine(raw, 4);
    // Re-smoothing would move the points; drawing as-is must not.
    expect(centerLine(line, 4)).not.toEqual(line);
    expect(strokeToPath(stroke(line, true))).not.toBe(inputToPath(line, 4, false));
  });
});

describe("drawnPoints", () => {
  it("smooths the pixel staircase the pen reports", () => {
    const before = medianTurn(staircase);
    const after = medianTurn(drawnPoints(stroke(staircase, false, "stairs")));
    expect(before).toBeGreaterThan(10);
    expect(after).toBeLessThan(before / 3);
  });

  it("keeps both ends of the stroke where they are", () => {
    const out = drawnPoints(stroke(staircase, false, "ends"));
    expect(out[0]).toEqual(staircase[0]);
    expect(out.at(-1)).toEqual(staircase.at(-1));
  });

  it("leaves dots and two-point strokes alone", () => {
    const dot = stroke([{ x: 1, y: 1, pressure: 0.5 }], false, "dot");
    const two = stroke([{ x: 1, y: 1, pressure: 0.5 }, { x: 3, y: 1, pressure: 0.5 }], false, "two");
    expect(drawnPoints(dot)).toBe(dot.points);
    expect(drawnPoints(two)).toBe(two.points);
  });

  it("reuses the smoothed line while the stroke exists", () => {
    const s = stroke(staircase, false, "cached");
    expect(drawnPoints(s)).toBe(drawnPoints(s));
  });

  it("forgets a stroke that is gone, so a redraw cannot show its old shape", () => {
    const s = stroke(staircase, false, "gone");
    const first = drawnPoints(s);
    pruneDrawn(new Set(["other"]));
    const again = drawnPoints(s);
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });

  it("keeps the lines of the strokes that survive a prune", () => {
    const s = stroke(staircase, false, "kept");
    const first = drawnPoints(s);
    pruneDrawn(new Set(["kept"]));
    expect(drawnPoints(s)).toBe(first);
  });

  it("never reads an edited stroke's old line: an edit mints a new id", () => {
    const before = stroke(staircase, false, "v1");
    const oldLine = drawnPoints(before);
    const edited = stroke(staircase.map((p) => ({ ...p, y: p.y + 10 })), false, "v2");
    expect(drawnPoints(edited)).not.toEqual(oldLine);
  });

  it("returns the stored centre line of a smoothed stroke as it is", () => {
    const line = centerLine(raw, 4);
    const s = stroke(line, true, "centre");
    expect(drawnPoints(s)).toBe(line);
  });

  it("gives the outline the same line as a one-off render of the input", () => {
    const s = stroke(staircase, false, "same");
    expect(strokeToPath(s)).toBe(inputToPath(staircase, 4, false));
  });
});
