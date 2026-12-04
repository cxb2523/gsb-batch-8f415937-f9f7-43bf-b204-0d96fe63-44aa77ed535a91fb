import { describe, expect, it } from "vitest";
import type { Point2D } from "#lib/util/canvasBounds.ts";
import { dragTransform, recognizeShape, shapePoints, snapLineEnd, type Shape } from "./shapes";

/** Walks the corners with `per` points per edge and a small hand-like wobble. */
function drawn(corners: Point2D[], per = 30, wobble = 1.5): Point2D[] {
  const out: Point2D[] = [];
  let k = 0;
  for (let i = 0; i < corners.length - 1; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    for (let j = 0; j < per; j++) {
      const t = j / per;
      const w = Math.sin(k++ * 0.7) * wobble;
      out.push({ x: a.x + (b.x - a.x) * t + nx * w, y: a.y + (b.y - a.y) * t + ny * w });
    }
  }
  out.push(corners[corners.length - 1]);
  return out;
}

function ellipse(cx: number, cy: number, rx: number, ry: number, wobble = 1.5, n = 120): Point2D[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const w = 1 + (Math.sin(i * 0.9) * wobble) / Math.max(rx, ry);
    return { x: cx + Math.cos(t) * rx * w, y: cy + Math.sin(t) * ry * w };
  });
}

describe("recognizeShape", () => {
  it("straightens a wobbly line and snaps it level", () => {
    const s = recognizeShape(drawn([{ x: 0, y: 0 }, { x: 200, y: 6 }]));
    expect(s?.kind).toBe("line");
    if (s?.kind !== "line") return;
    expect(s.from).toEqual({ x: 0, y: 0 });
    expect(s.to.y).toBeCloseTo(0);
    expect(s.to.x).toBeCloseTo(Math.hypot(200, 6));
  });

  it("keeps a slanted line's angle", () => {
    const s = recognizeShape(drawn([{ x: 0, y: 0 }, { x: 200, y: 60 }]));
    expect(s).toMatchObject({ kind: "line", to: { x: 200, y: 60 } });
  });

  it("turns a rough rectangle into an upright one", () => {
    const s = recognizeShape(
      drawn([{ x: 2, y: 0 }, { x: 200, y: 4 }, { x: 198, y: 120 }, { x: 0, y: 118 }, { x: 3, y: 2 }]),
    );
    expect(s?.kind).toBe("polygon");
    if (s?.kind !== "polygon") return;
    expect(s.corners).toHaveLength(4);
    // Axis-aligned: opposite sides share a coordinate.
    const xs = new Set(s.corners.map((c) => Math.round(c.x)));
    const ys = new Set(s.corners.map((c) => Math.round(c.y)));
    expect(xs.size).toBe(2);
    expect(ys.size).toBe(2);
  });

  it("finds a triangle, wherever the stroke starts", () => {
    const tri = [{ x: 100, y: 0 }, { x: 200, y: 170 }, { x: 0, y: 170 }];
    // Start half-way along an edge, as people often do.
    const start = { x: 150, y: 85 };
    const s = recognizeShape(drawn([start, tri[1], tri[2], tri[0], start]));
    expect(s?.kind).toBe("polygon");
    if (s?.kind === "polygon") expect(s.corners).toHaveLength(3);
  });

  it("recognises a circle and an ellipse", () => {
    const c = recognizeShape(ellipse(100, 100, 80, 78));
    expect(c).toMatchObject({ kind: "ellipse", angle: 0 });
    if (c?.kind === "ellipse") expect(c.rx).toBe(c.ry);

    const e = recognizeShape(ellipse(0, 0, 150, 60));
    expect(e?.kind).toBe("ellipse");
    if (e?.kind !== "ellipse") return;
    expect(Math.max(e.rx, e.ry)).toBeGreaterThan(140);
    expect(Math.min(e.rx, e.ry)).toBeLessThan(70);
  });

  it("leaves open curves and scribbles alone", () => {
    const arc = Array.from({ length: 50 }, (_, i) => ({ x: Math.cos(i / 20) * 100, y: Math.sin(i / 20) * 100 }));
    expect(recognizeShape(arc)).toBeUndefined();
    const zigzag = Array.from({ length: 40 }, (_, i) => ({ x: i * 5, y: (i % 2) * 40 }));
    expect(recognizeShape(zigzag)).toBeUndefined();
    expect(recognizeShape([{ x: 1, y: 1 }])).toBeUndefined();
  });
});

describe("snapLineEnd", () => {
  it("snaps to 45° only when close", () => {
    const d = snapLineEnd({ x: 0, y: 0 }, { x: 100, y: 97 });
    expect(d.x).toBeCloseTo(d.y);
    expect(snapLineEnd({ x: 0, y: 0 }, { x: 100, y: 60 })).toEqual({ x: 100, y: 60 });
  });
});

describe("shapePoints", () => {
  it("closes polygons and ellipses", () => {
    const p = shapePoints({ kind: "polygon", corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] });
    expect(p).toHaveLength(31);
    expect(p[p.length - 1]).toEqual(p[0]);
    const e = shapePoints({ kind: "ellipse", center: { x: 0, y: 0 }, rx: 2, ry: 1, angle: 0 });
    expect(e[0].x).toBeCloseTo(e[e.length - 1].x);
    expect(e[0].y).toBeCloseTo(e[e.length - 1].y);
  });
});

describe("dragTransform", () => {
  const ellipse: Shape = { kind: "ellipse", center: { x: 0, y: 0 }, rx: 60, ry: 30, angle: 0.3 };
  const rect: Shape = {
    kind: "polygon",
    corners: [{ x: -50, y: -20 }, { x: 50, y: -20 }, { x: 50, y: 20 }, { x: -50, y: 20 }],
  };

  it("scales about the centre, keeping proportions, while the pen stays on its ray", () => {
    const s = dragTransform(ellipse, { x: 0, y: -30 }, { x: 0, y: -75 });
    if (s.kind !== "ellipse") throw new Error(s.kind);
    expect(s.center).toEqual({ x: 0, y: 0 });
    expect(s.rx).toBeCloseTo(150);
    expect(s.ry).toBeCloseTo(75);
    expect(s.angle).toBeCloseTo(0.3);
  });

  it("turns with the pen going round the centre", () => {
    const turn = Math.PI / 6; // 30°, not near a multiple of 45°
    const p = { x: 50 * Math.cos(turn), y: 50 * Math.sin(turn) };
    const s = dragTransform(rect, { x: 50, y: 0 }, p);
    if (s.kind !== "polygon") throw new Error(s.kind);
    // Same size, the first edge now at 30°.
    const [a, b, c] = s.corners;
    expect(Math.atan2(b.y - a.y, b.x - a.x)).toBeCloseTo(turn);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(100);
    expect(Math.hypot(c.x - b.x, c.y - b.y)).toBeCloseTo(40);
    const e = dragTransform(ellipse, { x: 60, y: 0 }, { x: 120 * Math.cos(turn), y: 120 * Math.sin(turn) });
    if (e.kind !== "ellipse") throw new Error(e.kind);
    expect(e.angle).toBeCloseTo(0.3 + turn);
    expect(e.rx).toBeCloseTo(120);
  });

  it("snaps a small turn back to none, and one near 90° to 90°", () => {
    const tilt = (a: number) => ({ x: 80 * Math.cos(a), y: 80 * Math.sin(a) });
    const level = dragTransform(rect, { x: 50, y: 0 }, tilt(0.05));
    if (level.kind !== "polygon") throw new Error(level.kind);
    expect(level.corners[0].y).toBeCloseTo(level.corners[1].y);
    expect(level.corners[1].x).toBeCloseTo(80);
    const upright = dragTransform(rect, { x: 50, y: 0 }, tilt(Math.PI / 2 + 0.05));
    if (upright.kind !== "polygon") throw new Error(upright.kind);
    expect(upright.corners[0].x).toBeCloseTo(upright.corners[1].x);
  });

  it("shrinks as the pen comes closer, but not to nothing", () => {
    const half = dragTransform(rect, { x: 50, y: 0 }, { x: 25, y: 0 });
    if (half.kind !== "polygon") throw new Error(half.kind);
    expect(half.corners[1].x).toBeCloseTo(25);
    const tiny = dragTransform(rect, { x: 50, y: 0 }, { x: 0, y: 0 });
    if (tiny.kind !== "polygon") throw new Error(tiny.kind);
    expect(Math.hypot(tiny.corners[1].x, tiny.corners[1].y)).toBeCloseTo(Math.hypot(5, 2));
  });

  it("leaves lines alone", () => {
    const line: Shape = { kind: "line", from: { x: 0, y: 0 }, to: { x: 10, y: 0 } };
    expect(dragTransform(line, { x: 10, y: 0 }, { x: 50, y: 50 })).toBe(line);
  });
});

describe("shapePoints for a path", () => {
  it("keeps every corner and ends where the path ends", () => {
    const pts = shapePoints({ kind: "path", points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] });
    expect(pts[0]).toMatchObject({ x: 0, y: 0 });
    expect(pts.some((p) => p.x === 10 && p.y === 0)).toBe(true);
    expect(pts[pts.length - 1]).toMatchObject({ x: 10, y: 10 });
  });
});
