import type { BackgroundPattern, Page } from "#lib/tauri/bindings.ts";

/*
 * Paper patterns, described once for the four places that draw them: the
 * editor (Paper.svelte, SVG), canvas renders (draw.ts: export, thumbnails,
 * presenter), SVG export (render/svg.ts) and the previews in Page setup
 * (BackgroundPatterns.svelte).
 *
 * `s` is `Page.pattern_scale`, the ruling's spacing. Most patterns repeat
 * as a tile; Cornell and Margin are the ruled tile plus guide lines placed
 * relative to the page (`paperGuides`), which an infinite page does not
 * have.
 */

export const SQRT3 = Math.sqrt(3);

/** The repeating part of a pattern: horizontal rules, lines and dots, in tile units. */
export interface PaperTile {
  width: number;
  height: number;
  /** y of full-width horizontal rules. */
  rules: number[];
  /** Vertical rules (x), full height. */
  columns: number[];
  /**
   * One period of slanted lines, running past the tile vertically. A
   * canvas draws each tile's part between its top and bottom (`lineBand`);
   * an SVG pattern clips at the tile, so it also draws the copies one and
   * two tiles to either side (`lineCopies`), which continue them.
   */
  lines: [number, number, number, number][];
  /** Dots at the tile's corner (an SVG pattern draws all four corners). */
  dots: [number, number][];
}

/** A line's part between y = top and y = bottom. */
export function lineBand([x1, y1, x2, y2]: PaperTile["lines"][number], top: number, bottom: number) {
  const at = (y: number) => x1 + ((y - y1) * (x2 - x1)) / (y2 - y1);
  return [at(top), top, at(bottom), bottom] as const;
}

/** The tile's lines with their copies shifted by -2..2 tile widths (for SVG patterns). */
export function lineCopies(t: PaperTile): PaperTile["lines"] {
  return [-2, -1, 0, 1, 2].flatMap((k) =>
    t.lines.map(([x1, y1, x2, y2]) => [x1 + k * t.width, y1, x2 + k * t.width, y2] as PaperTile["lines"][number]),
  );
}

/** Where to draw a dot in an SVG pattern: every corner, since the tile clips it. */
export function dotCopies(t: PaperTile): [number, number][] {
  return t.dots.flatMap(([x, y]) => [
    [x, y],
    [x + t.width, y],
    [x, y + t.height],
    [x + t.width, y + t.height],
  ]);
}

/** Ruled patterns are drawn as lines plus guides. */
const RULED: BackgroundPattern[] = ["Lines", "Cornell", "Margin"];

export function paperTile(pattern: BackgroundPattern | null, s: number): PaperTile | null {
  if (!pattern || s <= 0) return null;
  const tile = (width: number, height: number, t: Partial<PaperTile>): PaperTile => ({
    width,
    height,
    rules: [],
    columns: [],
    lines: [],
    dots: [],
    ...t,
  });
  if (RULED.includes(pattern)) return tile(s, s, { rules: [0] });
  switch (pattern) {
    case "Squares":
      return tile(s, s, { rules: [0], columns: [0] });
    case "Dots":
      return tile(s, s, { dots: [[0, 0]] });
    case "Staff": {
      // A staff of five lines s/3 apart, then a gap: one staff every 4s.
      const gap = s / 3;
      return tile(s, 4 * s, { rules: [0, 1, 2, 3, 4].map((i) => s + i * gap) });
    }
    case "Isometric": {
      // A triangle grid of side s: rules every h/2, and lines at ±60° through
      // the lattice points, which sit at (k s, h/4) and (k s + s/2, 3h/4).
      const h = s * SQRT3;
      // Through (0, h/4), from y = -h to y = 2h.
      const up = (h + h / 4) / SQRT3;
      const down = (2 * h - h / 4) / SQRT3;
      const lines: PaperTile["lines"] = [
        [-up, -h, down, 2 * h],
        [up, -h, -down, 2 * h],
      ];
      return tile(s, h, { rules: [h / 4, (3 * h) / 4], lines });
    }
    default:
      return null;
  }
}

/**
 * The line spacing range offered for a page, scaled with its width: a page
 * from before the units doubled (A4 = 794 wide) gets 8–64, and an imported
 * PDF page of any size gets ruling that fits it. Infinite pages use the A4
 * range (16–128, about 2–17 mm). `fallback` is the spacing a new page of
 * this width gets.
 */
export function spacingRange(page: Pick<Page, "width">) {
  const k = page.width > 0 ? page.width / 1587 : 1;
  const at = (v: number) => Math.max(1, Math.round(v * k));
  return { min: at(16), max: at(128), step: at(4), fallback: at(48) };
}

/** A line placed relative to the page. */
export interface PaperGuide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** null: the page's pattern colour. */
  color: string | null;
  /** Line width, in multiples of the ruling's. */
  weight: number;
}

/** A text label placed relative to the page (e.g. day headings on a weekly planner). */
export interface PaperLabel {
  x: number;
  y: number;
  text: string;
  size: number;
  bold?: boolean;
  /** null: the page's pattern colour. */
  color: string | null;
}

/** The red of a margin line. */
export const MARGIN_RED = "#e5848e";
/** Neutral slate legible on light, cream, grey and dark paper (like PAGE_DATE). */
export const PLANNER_TEXT = "#7e7e8c";

const WEEKLY_CELLS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Notes"] as const;

interface WeeklyLayout {
  left: number;
  right: number;
  headerY: number;
  headerFont: number;
  gridTop: number;
  gridBottom: number;
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  headH: number;
}

function weeklyLayout(w: number, h: number): WeeklyLayout {
  const padX = Math.round(w * 0.05);
  const topY = Math.round(h * 0.055);
  const bottomY = Math.round(h * 0.96);
  const headerY = Math.round(topY + h * 0.045);
  const headerFont = Math.round(Math.max(18, Math.min(44, h * 0.022)));
  const gridTop = Math.round(headerY + h * 0.016);
  const left = padX;
  const right = w - padX;
  const landscape = w > h;
  const cols = landscape ? 4 : 2;
  const rows = landscape ? 2 : 4;
  const cellW = (right - left) / cols;
  const cellH = (bottomY - gridTop) / rows;
  const headH = Math.round(Math.min(cellH * 0.16, Math.max(36, Math.min(w, h) * 0.038)));
  return { left, right, headerY, headerFont, gridTop, gridBottom: bottomY, cols, rows, cellW, cellH, headH };
}

/**
 * Guide lines of a page's pattern (Cornell, Margin, Weekly).
 * On an endless vertical page (`width > 0 && height < 0`), pass `sheetHeight`
 * so vertical guides (Margin, Cornell cue line) extend down the sheet.
 */
export function paperGuides(
  page: Pick<Page, "pattern" | "width" | "height"> & { pattern_scale?: number },
  sheetHeight?: number,
): PaperGuide[] {
  const w = page.width;
  const h = page.height > 0 ? page.height : (sheetHeight ?? 0);
  if (!(w > 0 && h > 0)) return [];
  const fixed = page.height > 0;
  switch (page.pattern) {
    case "Margin": {
      const x = Math.round(w * 0.12);
      return [{ x1: x, y1: 0, x2: x, y2: h, color: MARGIN_RED, weight: 1.5 }];
    }
    case "Cornell": {
      const x = Math.round(w * 0.3);
      if (!fixed) return [{ x1: x, y1: 0, x2: x, y2: h, color: null, weight: 3 }];
      const y = Math.round(h * 0.8);
      return [
        // Heavier than the ruling, or the summary line is lost among it.
        { x1: x, y1: 0, x2: x, y2: y, color: null, weight: 3 },
        { x1: 0, y1: y, x2: w, y2: y, color: null, weight: 3 },
      ];
    }
    case "Weekly": {
      if (!fixed) return [];
      const l = weeklyLayout(w, h);
      const guides: PaperGuide[] = [
        // Top "Week" header rule.
        { x1: l.left, y1: l.headerY, x2: l.right, y2: l.headerY, color: null, weight: 2 },
        // Outer grid frame.
        { x1: l.left, y1: l.gridTop, x2: l.right, y2: l.gridTop, color: null, weight: 2.2 },
        { x1: l.left, y1: l.gridBottom, x2: l.right, y2: l.gridBottom, color: null, weight: 2.2 },
        { x1: l.left, y1: l.gridTop, x2: l.left, y2: l.gridBottom, color: null, weight: 2.2 },
        { x1: l.right, y1: l.gridTop, x2: l.right, y2: l.gridBottom, color: null, weight: 2.2 },
      ];
      for (let c = 1; c < l.cols; c++) {
        const x = Math.round(l.left + c * l.cellW);
        guides.push({ x1: x, y1: l.gridTop, x2: x, y2: l.gridBottom, color: null, weight: 2 });
      }
      for (let r = 1; r < l.rows; r++) {
        const y = Math.round(l.gridTop + r * l.cellH);
        guides.push({ x1: l.left, y1: y, x2: l.right, y2: y, color: null, weight: 2 });
      }
      const step = page.pattern_scale ?? 0;
      const inset = Math.round(l.cellW * 0.03);
      for (let r = 0; r < l.rows; r++) {
        const y0 = l.gridTop + r * l.cellH;
        const y1 = y0 + l.cellH;
        const headY = Math.round(y0 + l.headH);
        guides.push({ x1: l.left, y1: headY, x2: l.right, y2: headY, color: null, weight: 1.5 });
        if (step > 0) {
          for (let y = headY + step; y <= y1 - step * 0.35; y += step) {
            const ry = Math.round(y);
            for (let c = 0; c < l.cols; c++) {
              const x0 = Math.round(l.left + c * l.cellW);
              const x1 = Math.round(l.left + (c + 1) * l.cellW);
              guides.push({ x1: x0 + inset, y1: ry, x2: x1 - inset, y2: ry, color: null, weight: 0.8 });
            }
          }
        }
      }
      return guides;
    }
    default:
      return [];
  }
}

/** Text labels of a page's pattern (day headers on a weekly planner). */
export function paperLabels(page: Pick<Page, "pattern" | "width" | "height">): PaperLabel[] {
  const { width: w, height: h } = page;
  if (!(w > 0 && h > 0) || page.pattern !== "Weekly") return [];
  const l = weeklyLayout(w, h);
  const labels: PaperLabel[] = [
    {
      x: l.left,
      y: Math.round(l.headerY - l.headerFont * 0.35),
      text: "Week",
      size: l.headerFont,
      bold: true,
      color: PLANNER_TEXT,
    },
  ];
  const dayFont = Math.round(Math.max(12, Math.min(30, l.headH * 0.46)));
  const padLeft = Math.round(l.cellW * 0.035);
  for (let i = 0; i < WEEKLY_CELLS.length; i++) {
    const r = Math.floor(i / l.cols);
    const c = i % l.cols;
    const x0 = l.left + c * l.cellW;
    const y0 = l.gridTop + r * l.cellH;
    labels.push({
      x: Math.round(x0 + padLeft),
      y: Math.round(y0 + l.headH * 0.68),
      text: WEEKLY_CELLS[i],
      size: dayFont,
      bold: true,
      color: PLANNER_TEXT,
    });
  }
  return labels;
}
