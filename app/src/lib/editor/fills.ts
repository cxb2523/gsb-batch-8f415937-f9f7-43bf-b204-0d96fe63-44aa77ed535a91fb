import type { Point } from "#lib/tauri/bindings.ts";
import type { StrokeBlock } from "./blocks";
import type { Shape } from "./shapes";

/*
 * Filled shapes. A closed shape (rectangle, ellipse, triangle, from the
 * shape tool or hold-to-snap) can carry a fill colour on its stroke
 * (`Stroke.fill`, `fill_opacity`), drawn behind the outline along the
 * stroke's points. There is no separate shape block: moving, scaling,
 * rotating, arranging, copying and exporting a filled shape work as they
 * do for any stroke.
 *
 * What new shapes get is the `ShapeFill` setting of the shape options:
 * none, a light tint of the ink colour (for callouts and Venn diagrams), or
 * a custom colour and opacity.
 */

export type FillMode = "none" | "tint" | "custom";

export interface ShapeFill {
  mode: FillMode;
  /** The custom colour. */
  color: string;
  /** The custom opacity (0..1). */
  opacity: number;
}

/** Opacity of the tint: enough to see, light enough to write over. */
export const TINT_OPACITY = 0.18;

export const DEFAULT_FILL: ShapeFill = { mode: "none", color: "#89b4fa", opacity: 0.35 };

/** The fill fields a stroke gets, for ink of colour `ink`. */
export function fillFields(f: ShapeFill, ink: string): { fill?: string; fill_opacity?: number } {
  switch (f.mode) {
    case "none":
      return {};
    case "tint":
      return { fill: ink, fill_opacity: TINT_OPACITY };
    case "custom":
      return { fill: f.color, fill_opacity: f.opacity };
  }
}

/** Shapes that enclose an area and can be filled. */
export function isClosedShape(s: Shape): boolean {
  return s.kind === "polygon" || s.kind === "ellipse";
}

/**
 * Whether a stroke is closed: it ends where it starts (closed shapes do
 * exactly). A freehand loop counts when its ends are within a line width.
 */
export function isClosedStroke(s: StrokeBlock): boolean {
  const p = s.points;
  if (p.length < 3) return false;
  const a = p[0];
  const b = p[p.length - 1];
  return Math.hypot(a.x - b.x, a.y - b.y) <= Math.max(1e-3, s.thickness);
}

/** The stroke without its fill (as the eraser leaves the pieces). */
export function withoutFill(s: StrokeBlock): StrokeBlock {
  if (s.fill === undefined && s.fill_opacity === undefined) return s;
  const { fill, fill_opacity, ...rest } = s;
  return rest;
}

/** SVG path data of the area a stroke encloses. */
export function fillPathData(points: Point[]): string {
  if (points.length < 3) return "";
  const n = (v: number) => +v.toFixed(2);
  return `M${points.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}Z`;
}

/** The fill as drawn: colour and opacity, or null if the stroke has none. */
export function strokeFill(s: StrokeBlock): { color: string; opacity: number } | null {
  if (!s.fill) return null;
  return { color: s.fill, opacity: Math.min(1, Math.max(0, s.fill_opacity ?? 1)) * s.opacity };
}

/** Parses a saved `ShapeFill`, or undefined if it is not one. */
export function parseShapeFill(v: unknown): ShapeFill | undefined {
  if (!v || typeof v !== "object") return;
  const f = v as Record<string, unknown>;
  if (f.mode !== "none" && f.mode !== "tint" && f.mode !== "custom") return;
  if (typeof f.color !== "string" || !/^#[0-9a-f]{3,8}$/i.test(f.color)) return;
  if (typeof f.opacity !== "number" || !(f.opacity > 0 && f.opacity <= 1)) return;
  return { mode: f.mode, color: f.color, opacity: f.opacity };
}
