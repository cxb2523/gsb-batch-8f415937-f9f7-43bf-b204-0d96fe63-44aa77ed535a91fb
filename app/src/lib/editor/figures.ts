import type { Point2D } from "#lib/util/canvasBounds.ts";
import { snapLineEnd, type Shape } from "./shapes";

/*
 * The shape tool: drag from one corner to the other and the figure fills
 * that box (a line or arrow runs from where the pen went down to where it
 * is). A figure is a list of `Shape`s, each stored as its own stroke, so a
 * coordinate system is several strokes (axes and arrowheads) that select,
 * recolour and erase like any ink. Nothing in the file format knows about
 * figures.
 */

export const FIGURES = [
  "line",
  "arrow",
  "rectangle",
  "ellipse",
  "triangle",
  "right-triangle",
  "axes",
  "axes-cross",
  "axes-3d",
] as const;

export type Figure = (typeof FIGURES)[number];

export const FIGURE_LABELS: Record<Figure, string> = {
  line: "Line",
  arrow: "Arrow",
  rectangle: "Rectangle (square when close)",
  ellipse: "Ellipse (circle when close)",
  triangle: "Triangle",
  "right-triangle": "Right triangle",
  axes: "Axes, positive only",
  "axes-cross": "Axes, positive and negative",
  "axes-3d": "Axes, three-dimensional",
};

/** A box this close to square (fraction of its longer side) makes a square or circle. */
const SQUARE = 0.08;
/** Arrowhead length: this many stroke widths... */
const HEAD_WIDTHS = 4;
/** ...but at least this long (content units)... */
const HEAD_MIN = 10;
/** ...and at most this fraction of the arrow. */
const HEAD_MAX = 0.3;
/** Half the angle between an arrowhead's wings. */
const HEAD_ANGLE = (28 * Math.PI) / 180;
/** Where the 3D axes meet, as a fraction of the box from its top-left corner. */
const ORIGIN_3D = { x: 0.4, y: 0.6 };

/**
 * The shapes of `figure` dragged from `from` to `to`; empty while the drag
 * is too small to draw anything. `width` is the stroke width, which sizes
 * the arrowheads.
 */
export function figureShapes(figure: Figure, from: Point2D, to: Point2D, width: number): Shape[] {
  if (figure === "line" || figure === "arrow") {
    const end = snapLineEnd(from, to);
    if (end.x === from.x && end.y === from.y) return [];
    const line: Shape = { kind: "line", from, to: end };
    return figure === "arrow" ? [line, arrowHead(from, end, width)] : [line];
  }

  let w = Math.abs(to.x - from.x);
  let h = Math.abs(to.y - from.y);
  if (w === 0 || h === 0) return [];
  if ((figure === "rectangle" || figure === "ellipse") && Math.abs(w - h) <= SQUARE * Math.max(w, h))
    w = h = Math.max(w, h);
  // The box grows from where the pen went down, in the direction it went.
  // `fx`/`fy` is the pen-down side, `tx`/`ty` the far side: a figure that is
  // not symmetric mirrors when the pen crosses back over where it went down.
  const fx = from.x;
  const fy = from.y;
  const tx = to.x < from.x ? from.x - w : from.x + w;
  const ty = to.y < from.y ? from.y - h : from.y + h;
  const x0 = Math.min(fx, tx);
  const y0 = Math.min(fy, ty);
  const x1 = x0 + w;
  const y1 = y0 + h;

  switch (figure) {
    case "rectangle":
      return [{ kind: "polygon", corners: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] }];
    case "ellipse":
      return [{ kind: "ellipse", center: { x: x0 + w / 2, y: y0 + h / 2 }, rx: w / 2, ry: h / 2, angle: 0 }];
    case "triangle":
      // Apex on the pen-down side: dragging down points it up, dragging up points it down.
      return [{ kind: "polygon", corners: [{ x: x0 + w / 2, y: fy }, { x: tx, y: ty }, { x: fx, y: ty }] }];
    case "right-triangle":
      // Right angle below (or above) the pen, legs towards where it went.
      return [{ kind: "polygon", corners: [{ x: fx, y: fy }, { x: tx, y: ty }, { x: fx, y: ty }] }];
    case "axes": {
      // The origin is where the pen went down; the axes point the way it went.
      const o = { x: fx, y: fy };
      return [...axis(o, { x: tx, y: fy }, width), ...axis(o, { x: fx, y: ty }, width)];
    }
    case "axes-cross": {
      const cx = x0 + w / 2;
      const cy = y0 + h / 2;
      return [...axis({ x: x0, y: cy }, { x: x1, y: cy }, width), ...axis({ x: cx, y: y1 }, { x: cx, y: y0 }, width)];
    }
    case "axes-3d": {
      // z up, y to the right, x towards the viewer (down to the left).
      const o = { x: x0 + w * ORIGIN_3D.x, y: y0 + h * ORIGIN_3D.y };
      return [
        ...axis(o, { x: o.x, y: y0 }, width),
        ...axis(o, { x: x1, y: o.y }, width),
        ...axis(o, { x: x0, y: y1 }, width),
      ];
    }
  }
}

/** An axis from `from` to `to`, with an arrowhead at `to`. */
function axis(from: Point2D, to: Point2D, width: number): Shape[] {
  return [{ kind: "line", from, to }, arrowHead(from, to, width)];
}

/** The two wings of an arrowhead at `to`, for a line coming from `from`. */
export function arrowHead(from: Point2D, to: Point2D, width: number): Shape {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  const head = Math.min(Math.max(HEAD_WIDTHS * width, HEAD_MIN), HEAD_MAX * len);
  const back = Math.atan2(from.y - to.y, from.x - to.x);
  const wing = (a: number) => ({ x: to.x + Math.cos(a) * head, y: to.y + Math.sin(a) * head });
  return { kind: "path", points: [wing(back + HEAD_ANGLE), to, wing(back - HEAD_ANGLE)] };
}

/** An SVG path drawing `shape` as a thin outline (the figure picker's icons). */
export function shapeSvgPath(shape: Shape): string {
  const line = (pts: Point2D[]) => pts.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
  switch (shape.kind) {
    case "line":
      return line([shape.from, shape.to]);
    case "path":
      return line(shape.points);
    case "polygon":
      return `${line(shape.corners)} Z`;
    case "ellipse": {
      // Two half-arcs; icons only need upright ellipses.
      const { center: c, rx, ry } = shape;
      return `M${c.x - rx} ${c.y} A${rx} ${ry} 0 1 0 ${c.x + rx} ${c.y} A${rx} ${ry} 0 1 0 ${c.x - rx} ${c.y}`;
    }
  }
}

/** The picker icon of `figure`, as SVG paths in a 24×24 box. */
export function figureIcon(figure: Figure): string[] {
  // Lines and positive axes are shown dragged up and to the right, the rest down and to the right.
  const up = figure === "line" || figure === "arrow" || figure === "axes";
  const from = figure === "line" || figure === "arrow" ? { x: 4, y: 20 } : up ? { x: 3.5, y: 19.5 } : { x: 3.5, y: 4.5 };
  const to = figure === "line" || figure === "arrow" ? { x: 20, y: 4 } : up ? { x: 20.5, y: 4.5 } : { x: 20.5, y: 19.5 };
  return figureShapes(figure, from, to, 1.2).map(shapeSvgPath);
}
