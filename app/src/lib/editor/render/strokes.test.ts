import { describe, expect, it } from "vitest";
import type { Point, Stroke } from "#lib/tauri/bindings.ts";
import { drawnPoints } from "../svg";
import { prunePaths } from "./strokes";

/*
 * The Path2D caches in this module need a DOM canvas, so they are not built
 * here; what can be checked is that pruning them also prunes the denoised
 * line cache (`drawnPoints`), which is what keeps a redraw from showing a
 * deleted or edited stroke's old shape.
 */

// A stroke as the pen reports it on a 150% screen: a one-pixel staircase.
const Q = 2 / 3;
const staircase: Point[] = Array.from({ length: 80 }, (_, i) => {
  const t = i / 79;
  return {
    x: Math.round((t * 60) / Q) * Q,
    y: Math.round((Math.sin(t * Math.PI) * 15) / Q) * Q,
    pressure: 0.5,
  };
});

const stroke = (id: string, points: Point[]): Stroke => ({
  id,
  points,
  color: "#000",
  thickness: 4,
  opacity: 1,
});

describe("prunePaths", () => {
  it("drops the cached line of a stroke that no longer exists", () => {
    const s = stroke("deleted", staircase);
    const first = drawnPoints(s);
    prunePaths(new Set());
    const again = drawnPoints(s);
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });

  it("keeps the cached lines of the strokes that are still there", () => {
    const s = stroke("alive", staircase);
    const first = drawnPoints(s);
    prunePaths(new Set(["alive"]));
    expect(drawnPoints(s)).toBe(first);
  });

  it("an edited stroke (new id) never reuses the old shape's line", () => {
    const before = stroke("before-edit", staircase);
    const oldLine = drawnPoints(before);
    const edited = stroke("after-edit", staircase.map((p) => ({ ...p, x: p.x + 5 })));
    prunePaths(new Set(["after-edit"]));
    expect(drawnPoints(edited)).not.toEqual(oldLine);
  });
});
