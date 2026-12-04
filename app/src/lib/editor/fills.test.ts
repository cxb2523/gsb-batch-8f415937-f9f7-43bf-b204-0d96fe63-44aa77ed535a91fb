import { describe, expect, it } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { fillFields, fillPathData, isClosedStroke, strokeFill, TINT_OPACITY, withoutFill } from "./fills";
import { blockInPolygon, recolorBlock, type StrokeBlock } from "./blocks";
import { shapePoints } from "./shapes";

const square: StrokeBlock = {
  type: "Stroke",
  id: "sq",
  color: "#1e66f5",
  thickness: 2,
  opacity: 1,
  smoothed: true,
  points: shapePoints({ kind: "polygon", corners: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] }),
  fill: "#1e66f5",
  fill_opacity: TINT_OPACITY,
};

describe("fills", () => {
  it("gives new shapes the fill of the options", () => {
    expect(fillFields({ mode: "none", color: "#000000", opacity: 1 }, "#ff0000")).toEqual({});
    expect(fillFields({ mode: "tint", color: "#000000", opacity: 1 }, "#ff0000")).toEqual({ fill: "#ff0000", fill_opacity: TINT_OPACITY });
    expect(fillFields({ mode: "custom", color: "#00ff00", opacity: 0.5 }, "#ff0000")).toEqual({ fill: "#00ff00", fill_opacity: 0.5 });
  });

  it("knows closed shapes from open strokes", () => {
    expect(isClosedStroke(square)).toBe(true);
    expect(isClosedStroke({ ...square, points: square.points.slice(0, -5) })).toBe(false);
  });

  it("drops the fill without other changes", () => {
    const plain = withoutFill(square);
    expect(plain.fill).toBeUndefined();
    expect("fill_opacity" in plain).toBe(false);
    expect(plain.color).toBe(square.color);
    expect(strokeFill(plain)).toBeNull();
  });

  it("closes the fill path", () => {
    expect(fillPathData(square.points)).toMatch(/^M0 0L.*Z$/);
  });

  it("lets a tint follow the ink when recoloured, but not a custom fill", () => {
    const red = recolorBlock(square, "#ff0000") as StrokeBlock;
    expect(red.fill).toBe("#ff0000");
    const custom = recolorBlock({ ...square, fill: "#00ff00" }, "#ff0000") as StrokeBlock;
    expect(custom.fill).toBe("#00ff00");
  });

  it("selects a filled shape by a loop inside it (touch)", () => {
    const loop = [
      { x: 40, y: 40, pressure: 0.5 },
      { x: 60, y: 40, pressure: 0.5 },
      { x: 60, y: 60, pressure: 0.5 },
    ];
    expect(blockInPolygon(square as Block, loop)).toBe(true);
    expect(blockInPolygon(withoutFill(square) as Block, loop)).toBe(false);
  });
});
