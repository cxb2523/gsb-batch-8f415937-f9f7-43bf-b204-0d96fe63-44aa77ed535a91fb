import { describe, expect, it } from "vitest";
import { FIGURES, figureShapes } from "./figures";
import type { Shape } from "./shapes";

const o = { x: 0, y: 0 };

describe("figureShapes", () => {
  it("draws nothing for a drag that has no size yet", () => {
    for (const f of FIGURES) expect(figureShapes(f, o, o, 2)).toEqual([]);
  });

  it("fills the dragged box, whichever way the drag went", () => {
    const [r] = figureShapes("rectangle", { x: 100, y: 100 }, { x: 40, y: 70 }, 2);
    expect(r).toEqual({
      kind: "polygon",
      corners: [{ x: 40, y: 70 }, { x: 100, y: 70 }, { x: 100, y: 100 }, { x: 40, y: 100 }],
    });
  });

  it("makes a nearly square box a square and a circle", () => {
    const [r] = figureShapes("rectangle", o, { x: 100, y: 96 }, 2);
    expect(r.kind === "polygon" && r.corners[2]).toEqual({ x: 100, y: 100 });
    const [e] = figureShapes("ellipse", o, { x: 100, y: 96 }, 2);
    expect(e).toMatchObject({ kind: "ellipse", rx: 50, ry: 50, center: { x: 50, y: 50 } });
    const [wide] = figureShapes("ellipse", o, { x: 100, y: 50 }, 2);
    expect(wide).toMatchObject({ rx: 50, ry: 25 });
  });

  it("snaps lines to 45° and gives arrows a head at the end", () => {
    const [line, head] = figureShapes("arrow", o, { x: 100, y: 3 }, 2);
    expect(line.kind === "line" && line.to.y).toBeCloseTo(0);
    expect(head.kind).toBe("path");
    if (head.kind !== "path") return;
    expect(head.points[1].x).toBeCloseTo(Math.hypot(100, 3));
    // Both wings point back along the line.
    for (const w of [head.points[0], head.points[2]]) expect(w.x).toBeLessThan(head.points[1].x);
  });

  const lines = (s: Shape[]) => s.filter((x) => x.kind === "line");
  const heads = (s: Shape[]) => s.filter((x) => x.kind === "path");

  it("draws positive axes from where the pen went down, the way it went", () => {
    const s = figureShapes("axes", o, { x: 100, y: -80 }, 2);
    expect(lines(s)).toEqual([
      { kind: "line", from: o, to: { x: 100, y: 0 } },
      { kind: "line", from: o, to: { x: 0, y: -80 } },
    ]);
    expect(heads(s)).toHaveLength(2);
    const left = lines(figureShapes("axes", o, { x: -100, y: 80 }, 2));
    expect(left.map((l) => l.kind === "line" && l.to)).toEqual([{ x: -100, y: 0 }, { x: 0, y: 80 }]);
  });

  it("flips triangles when the drag crosses back over the start", () => {
    const corners = (to: { x: number; y: number }, f: "triangle" | "right-triangle") => {
      const [t] = figureShapes(f, o, to, 2);
      return t.kind === "polygon" ? t.corners : [];
    };
    // Dragged down: apex up. Dragged up: apex down.
    expect(corners({ x: 100, y: 80 }, "triangle")[0]).toEqual({ x: 50, y: 0 });
    expect(corners({ x: 100, y: -80 }, "triangle")).toEqual([{ x: 50, y: 0 }, { x: 100, y: -80 }, { x: 0, y: -80 }]);
    // Dragged left: the right angle is on the right.
    expect(corners({ x: -100, y: 80 }, "right-triangle")).toEqual([{ x: 0, y: 0 }, { x: -100, y: 80 }, { x: 0, y: 80 }]);
  });

  it("crosses the axes in the middle of the box", () => {
    const s = figureShapes("axes-cross", o, { x: 100, y: 80 }, 2);
    expect(lines(s)).toEqual([
      { kind: "line", from: { x: 0, y: 40 }, to: { x: 100, y: 40 } },
      { kind: "line", from: { x: 50, y: 80 }, to: { x: 50, y: 0 } },
    ]);
  });

  it("draws three axes for 3D, all from one origin", () => {
    const s = lines(figureShapes("axes-3d", o, { x: 100, y: 100 }, 2));
    expect(s).toHaveLength(3);
    const from = s.map((l) => l.kind === "line" && l.from);
    expect(new Set(from.map((p) => JSON.stringify(p))).size).toBe(1);
  });

  it("keeps arrowheads small on short arrows", () => {
    const [, head] = figureShapes("arrow", o, { x: 20, y: 0 }, 10);
    if (head.kind !== "path") throw new Error(head.kind);
    expect(Math.hypot(head.points[0].x - 20, head.points[0].y)).toBeCloseTo(6);
  });
});
