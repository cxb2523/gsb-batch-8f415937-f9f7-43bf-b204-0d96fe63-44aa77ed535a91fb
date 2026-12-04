import { describe, expect, it } from "vitest";
import { lineCopies, paperGuides, paperLabels, paperTile, spacingRange, SQRT3 } from "./paper";

describe("line spacing range", () => {
  it("scales with the page width", () => {
    expect(spacingRange({ width: 1587 })).toEqual({ min: 16, max: 128, step: 4, fallback: 48 });
    // A page from before the units doubled.
    expect(spacingRange({ width: 794 })).toEqual({ min: 8, max: 64, step: 2, fallback: 24 });
    expect(spacingRange({ width: -1 })).toEqual(spacingRange({ width: 1587 }));
    expect(spacingRange({ width: 10 }).min).toBe(1);
  });
});

describe("paper patterns", () => {
  it("ruled patterns share the lines tile", () => {
    for (const p of ["Lines", "Cornell", "Margin"] as const) expect(paperTile(p, 24)?.rules).toEqual([0]);
    expect(paperTile(null, 24)).toBeNull();
    expect(paperTile("Lines", 0)).toBeNull();
  });

  it("staff paper: five lines s/3 apart, one staff every 4s", () => {
    const t = paperTile("Staff", 24)!;
    expect(t.height).toBe(96);
    expect(t.rules).toEqual([24, 32, 40, 48, 56]);
  });

  it("isometric: its ±60° lines pass through the lattice points", () => {
    const s = 30;
    const t = paperTile("Isometric", s)!;
    const h = s * SQRT3;
    expect(t.height).toBeCloseTo(h);
    const onLine = ([x1, y1, x2, y2]: number[], x: number, y: number) =>
      Math.abs((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) < 1e-6 * Math.hypot(x2 - x1, y2 - y1) * 10;
    for (const [x, y] of [
      [0, h / 4],
      [s / 2, (3 * h) / 4],
      [s, h / 4],
    ])
      expect(lineCopies(t).filter((l) => onLine(l, x, y)).length).toBe(2);
    // Each line runs at 60° or 120° (which is -60° for a line), never level.
    for (const [x1, y1, x2, y2] of lineCopies(t))
      expect(Math.abs(Math.abs((y2 - y1) / (x2 - x1)) - SQRT3)).toBeLessThan(1e-9);
  });

  it("guides sit relative to the page, and not on infinite pages", () => {
    const a4 = { width: 794, height: 1123 };
    expect(paperGuides({ ...a4, pattern: "Margin" })).toEqual([{ x1: 95, y1: 0, x2: 95, y2: 1123, color: "#e5848e", weight: 1.5 }]);
    expect(paperGuides({ ...a4, pattern: "Cornell" })).toHaveLength(2);
    expect(paperGuides({ width: -1, height: -1, pattern: "Cornell" })).toEqual([]);
    expect(paperGuides({ ...a4, pattern: "Lines" })).toEqual([]);
  });

  it("weekly planner builds day headers and grid guides for portrait and landscape", () => {
    const portrait = { width: 1587, height: 2245, pattern: "Weekly" as const, pattern_scale: 48 };
    expect(paperTile("Weekly", 48)).toBeNull();
    const pLabels = paperLabels(portrait);
    expect(pLabels.map((l) => l.text)).toEqual([
      "Week",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
      "Notes",
    ]);
    // Portrait is 2x4: Monday and Tuesday share row 0 (same y), Wednesday starts row 1.
    expect(pLabels[1].y).toBe(pLabels[2].y);
    expect(pLabels[3].y).toBeGreaterThan(pLabels[1].y);

    const landscape = { width: 2245, height: 1587, pattern: "Weekly" as const, pattern_scale: 48 };
    const lLabels = paperLabels(landscape);
    // Landscape is 4x2: Monday..Thursday share row 0, Friday starts row 1.
    expect(lLabels[1].y).toBe(lLabels[4].y);
    expect(lLabels[5].y).toBeGreaterThan(lLabels[1].y);

    expect(paperGuides(portrait).length).toBeGreaterThan(paperGuides({ ...portrait, pattern_scale: 0 }).length);
    expect(paperGuides({ width: -1, height: -1, pattern: "Weekly" })).toEqual([]);
    expect(paperLabels({ width: -1, height: -1, pattern: "Weekly" })).toEqual([]);
  });
});
