import { describe, expect, it } from "vitest";
import type { Block, Point } from "#lib/tauri/bindings.ts";
import { blockBounds, blockInPolygon, mirrorBlock, transformBlock } from "./blocks";

const loop = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y, pressure: 0.5 },
  { x: x + w, y, pressure: 0.5 },
  { x: x + w, y: y + h, pressure: 0.5 },
  { x, y: y + h, pressure: 0.5 },
];

const image: Block = { type: "Image", id: "i", asset: "a", x: 0, y: 0, width: 1000, height: 600 };

describe("blockInPolygon for boxes", () => {
  it("touch: a loop across an edge selects it, though no corner is inside", () => {
    expect(blockInPolygon(image, loop(400, -50, 100, 100))).toBe(true);
  });

  it("touch: a small loop drawn inside the box selects it", () => {
    expect(blockInPolygon(image, loop(300, 200, 50, 50))).toBe(true);
  });

  it("touch: a loop beside the box does not", () => {
    expect(blockInPolygon(image, loop(1100, 0, 50, 50))).toBe(false);
  });

  it("contain: only a loop around the whole box", () => {
    expect(blockInPolygon(image, loop(-10, -10, 1020, 620), "contain")).toBe(true);
    expect(blockInPolygon(image, loop(400, -50, 100, 100), "contain")).toBe(false);
  });
});

const thickStroke: Block = {
  type: "Stroke",
  id: "blocks-thick-stroke",
  color: "#000000",
  thickness: 40,
  opacity: 1,
  points: [
    { x: 0, y: 100, pressure: 0.5 },
    { x: 200, y: 100, pressure: 0.5 },
  ],
};

const dotStroke: Block = {
  type: "Stroke",
  id: "blocks-dot-stroke",
  color: "#000000",
  thickness: 40,
  opacity: 1,
  points: [{ x: 100, y: 100, pressure: 0.5 }],
};

describe("blockInPolygon for strokes", () => {
  it("touch: selects when the loop touches the stroke edge without crossing the centreline", () => {
    // Stroke covers y in [80, 120]; loop sits in y in [60, 88] (touches top 8px of stroke, 12px away from centre)
    expect(blockInPolygon(thickStroke, loop(50, 60, 40, 28))).toBe(true);
  });

  it("touch: selects a small loop wholly inside a thick stroke", () => {
    expect(blockInPolygon(thickStroke, loop(80, 105, 10, 10))).toBe(true);
  });

  it("touch: does not select when the loop stays outside the stroke edge", () => {
    // Stroke top edge is at y = 80; loop bottom is at y = 75
    expect(blockInPolygon(thickStroke, loop(50, 40, 40, 35))).toBe(false);
  });

  it("touch: selects a single-point dot stroke by its radius", () => {
    expect(blockInPolygon(dotStroke, loop(115, 95, 20, 10))).toBe(true);
    expect(blockInPolygon(dotStroke, loop(125, 95, 20, 10))).toBe(false);
  });
});

describe("mirrorBlock", () => {
  const stroke: Extract<Block, { type: "Stroke" }> = {
    type: "Stroke",
    id: "blocks-mirror-stroke",
    color: "#000000",
    thickness: 4,
    opacity: 1,
    points: [
      { x: 10, y: 20, pressure: 0.5 },
      { x: 40, y: 80, pressure: 0.7 },
    ],
  };

  it("mirrors stroke points horizontally and vertically around the centre", () => {
    const h = mirrorBlock(stroke, "x", { x: 50, y: 50 });
    expect(h.type).toBe("Stroke");
    if (h.type === "Stroke") {
      expect(h.id).not.toBe(stroke.id);
      expect(h.points.map((p) => [p.x, p.y])).toEqual([
        [90, 20],
        [60, 80],
      ]);
    }

    const v = mirrorBlock(stroke, "y", { x: 50, y: 50 });
    if (v.type === "Stroke") {
      expect(v.points.map((p) => [p.x, p.y])).toEqual([
        [10, 80],
        [40, 20],
      ]);
    }
  });

  it("mirrors image position around the centre and round-trips when applied twice", () => {
    const img: Extract<Block, { type: "Image" }> = {
      type: "Image",
      id: "blocks-mirror-img",
      asset: "a",
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    };
    const h = mirrorBlock(img, "x", { x: 50, y: 50 });
    expect(h.type === "Image" && { x: h.x, y: h.y, width: h.width, height: h.height, flip_x: h.flip_x }).toEqual({
      x: 60,
      y: 20,
      width: 30,
      height: 40,
      flip_x: true,
    });
    const back = mirrorBlock(h, "x", { x: 50, y: 50 });
    expect(back.type === "Image" && { x: back.x, y: back.y, flip_x: back.flip_x }).toEqual({
      x: 10,
      y: 20,
      flip_x: undefined,
    });

    const v = mirrorBlock(img, "y", { x: 50, y: 50 });
    expect(v.type === "Image" && { x: v.x, y: v.y, flip_y: v.flip_y }).toEqual({
      x: 10,
      y: 40,
      flip_y: true,
    });
  });

  it("rotates bounds, lasso hit-testing, and text/image blocks accurately", () => {
    const img: Extract<Block, { type: "Image" }> = {
      type: "Image",
      id: "blocks-rot-img",
      asset: "a",
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      rotation: Math.PI / 2,
    };
    // 100x20 centred at (50, 10) rotated 90° becomes 20x100: x in [40, 60], y in [-40, 60]
    const b = blockBounds(img)!;
    expect(b.min.x).toBeCloseTo(40);
    expect(b.max.x).toBeCloseTo(60);
    expect(b.min.y).toBeCloseTo(-40);
    expect(b.max.y).toBeCloseTo(60);

    // Loop touching the rotated top end (around y = -30) hits; loop at old horizontal end (x = 90, y = 10) misses.
    expect(blockInPolygon(img, loop(45, -35, 10, 10))).toBe(true);
    expect(blockInPolygon(img, loop(85, 5, 10, 10))).toBe(false);

    // Rotating back -90° clears rotation cleanly.
    const unrot = transformBlock(img, { from: { x: 50, y: 10 }, to: { x: 50, y: 10 }, scale: 1, angle: -Math.PI / 2 });
    expect(unrot.type === "Image" && unrot.rotation).toBeUndefined();
  });
});
