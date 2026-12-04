import type { ImportedBlock, ImportedMedia, ImportedNote, ImportedPage } from "../../../app/src/lib/plugins/importTypes.ts";
import type { GnElement, GnNotebook, GnStroke, GnText, PathPoint, Pt, Rgba } from "./goodnotes.ts";

/*
 * GoodNotes elements as RedNotes blocks. GoodNotes measures in 6/11 of a
 * PDF point (132 per inch); RedNotes in 192 per inch, so everything is
 * scaled by 192/132 and GoodNotes' A4 becomes RedNotes' A4.
 */

export const SCALE = 192 / 132;

/** perfect-freehand thinning for strokes whose width varies (`editor/pressure.ts`, "strong"). */
const THINNING = 0.65;
/** Distance between sampled points along a curve, in GoodNotes units. */
const STEP = 1.5;
/** Font size when GoodNotes leaves it unset (its default text, about 13 pt). */
const FONT = 24;
/** Padding inside a sticky note. */
const STICKY_PAD = 16;

const hex = (c: Rgba) =>
  `#${c
    .slice(0, 3)
    .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0"))
    .join("")}`;

const s = (p: Pt) => ({ x: p.x * SCALE, y: p.y * SCALE });

/** Points along a quadratic curve, `t` in (0, 1], with the width interpolated where there is one. */
function quadPoints(a: PathPoint, c: PathPoint, e: PathPoint): PathPoint[] {
  const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(e.x - c.x, e.y - c.y);
  const n = Math.max(1, Math.ceil(len / STEP));
  const out: PathPoint[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const p: PathPoint = {
      x: u * u * a.x + 2 * u * t * c.x + t * t * e.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * e.y,
    };
    if (a.w !== undefined && c.w !== undefined && e.w !== undefined) p.w = u * u * a.w + 2 * u * t * c.w + t * t * e.w;
    out.push(p);
  }
  return out;
}

/** The centre line of a stroke, sampled. */
export function centreLine(start: PathPoint, quads: [PathPoint, PathPoint][]): PathPoint[] {
  const out = [start];
  let prev = start;
  for (const [c, e] of quads) {
    out.push(...quadPoints(prev, c, e));
    prev = e;
  }
  return out;
}

const median = (v: number[]) => {
  const sorted = [...v].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Width factors as pressure: perfect-freehand draws `thickness * (1 -
 * thinning * (1 - 2 * pressure))`, so a factor `r` of the nominal width
 * is the pressure `(r - 1 + thinning) / (2 * thinning)`.
 */
const pressureFor = (r: number) => Math.min(1, Math.max(0, (r - 1 + THINNING) / (2 * THINNING)));

function strokeBlocks(e: GnStroke): ImportedBlock[] {
  const color = hex(e.color);
  // RedNotes draws a stroke below full opacity as a highlighter, and only then.
  const opacity = e.highlighter ? Math.min(0.9, Math.max(0.1, e.color[3] || 0.5)) : 1;

  if (!e.start) {
    const thickness = Math.max(0.5, e.width * SCALE);
    const v = e.vector;
    if (v?.line && v.line.length >= 2) return [{ type: "Shape", shape: { kind: "path", points: v.line.map(s) }, color, thickness, opacity }];
    if (v?.polygon && v.polygon.length >= 3) return [{ type: "Shape", shape: { kind: "polygon", corners: v.polygon.map(s) }, color, thickness, opacity }];
    return [];
  }

  const line = centreLine(e.start, e.quads);
  // Format B stores a width factor per point, format C the width itself.
  const widths = line.map((p) => p.w).filter((w) => w !== undefined);
  const base = e.tool === 5 ? 1 : widths.length ? median(widths) : 0;
  const varies = widths.length === line.length && base > 0 && widths.some((w) => Math.abs(w - base) > base * 0.05);
  const thickness = Math.max(0.5, (e.tool === 5 ? e.width : base || e.width) * SCALE);

  return [
    {
      type: "Stroke",
      points: line.map((p) => ({ ...s(p), pressure: varies ? pressureFor(p.w! / base) : 0.5 })),
      color,
      thickness,
      opacity,
      smoothed: true,
      ...(varies ? { thinning: THINNING } : {}),
    },
  ];
}

function textBlock(t: GnText, x: number, y: number, width: number): ImportedBlock {
  return {
    type: "Text",
    x: x * SCALE,
    y: y * SCALE,
    // RedNotes wraps a little differently; some slack keeps GoodNotes' lines whole.
    width: width * SCALE * 1.1,
    text: t.text,
    font_size: (t.fontSize ?? FONT) * SCALE,
    color: t.color && t.color[3] > 0 ? hex(t.color) : "#000000",
  };
}

const rect = (o: Pt, w: number, h: number): Pt[] => [o, { x: o.x + w, y: o.y }, { x: o.x + w, y: o.y + h }, { x: o.x, y: o.y + h }];

function blocks(e: GnElement, media: (attachment: string, kind: ImportedMedia["kind"]) => ImportedMedia | undefined): ImportedBlock[] {
  switch (e.type) {
    case "stroke":
      return strokeBlocks(e);

    case "image": {
      const m = media(e.attachment, e.media === 3 ? "pdf" : "image");
      if (!m) return [];
      return [{ type: "Image", x: e.x * SCALE, y: e.y * SCALE, width: e.width * SCALE, height: e.height * SCALE, media: m }];
    }

    case "shape": {
      const out: ImportedBlock[] = [];
      const size = e.size ?? { x: 0, y: 0 };
      const fillAlpha = e.fill?.[3] ?? 0;
      const outline = e.strokeWidth > 0 && (e.strokeColor?.[3] ?? 0) > 0;
      if (e.geometry && size.x > 0 && size.y > 0 && (outline || fillAlpha > 0)) {
        const shape =
          e.geometry === "rect"
            ? ({ kind: "polygon", corners: rect(e.origin, size.x, size.y).map(s) } as const)
            : ({
                kind: "ellipse",
                center: s({ x: e.origin.x + size.x / 2, y: e.origin.y + size.y / 2 }),
                rx: (size.x / 2) * SCALE,
                ry: (size.y / 2) * SCALE,
                angle: 0,
              } as const);
        out.push({
          type: "Shape",
          shape,
          // A shape without an outline gets a hairline in its fill colour.
          color: hex(outline ? e.strokeColor! : e.fill!),
          thickness: outline ? e.strokeWidth * SCALE : 0.5,
          ...(fillAlpha > 0 ? { fill: hex(e.fill!), fill_opacity: fillAlpha } : {}),
        });
      }
      if (e.text) {
        const t = e.text.size ?? size;
        // Centred in a shape; a text box (no outline or fill) starts at its corner.
        const inShape = out.length > 0;
        const x = inShape ? e.origin.x + Math.max(0, (size.x - t.x) / 2) : e.origin.x;
        const y = inShape ? e.origin.y + Math.max(0, (size.y - t.y) / 2) : e.origin.y;
        out.push(textBlock(e.text, x, y, Math.max(t.x, 32)));
      }
      return out;
    }

    case "sticky": {
      const size = e.size ?? { x: 256, y: 256 };
      const out: ImportedBlock[] = [
        {
          type: "Shape",
          shape: { kind: "polygon", corners: rect(e.origin, size.x, size.y).map(s) },
          color: hex(e.color),
          thickness: 0.5,
          fill: hex(e.color),
          fill_opacity: 1,
        },
      ];
      if (e.text) out.push(textBlock(e.text, e.origin.x + STICKY_PAD, e.origin.y + STICKY_PAD, size.x - 2 * STICKY_PAD));
      return out;
    }

    case "textbox":
      return [textBlock(e.text, e.x, e.y, e.width)];

    case "connector": {
      const color = e.strokeColor && e.strokeColor[3] > 0 ? hex(e.strokeColor) : "#000000";
      const thickness = Math.max(0.5, e.strokeWidth * SCALE);
      if (e.curve) {
        const [a, c, b] = e.curve;
        const points = [a, ...quadPoints(a, c, b)].map((p) => ({ ...s(p), pressure: 0.5 }));
        return [{ type: "Stroke", points, color, thickness, smoothed: true }];
      }
      return [{ type: "Shape", shape: { kind: "path", points: e.points.map(s) }, color, thickness }];
    }
  }
}

/**
 * The notebook for the app. `file(path)` gives an attachment's bytes;
 * each attachment becomes one Blob, so one paper PDF shared by every page
 * is stored once.
 */
export function convert(nb: GnNotebook, file: (attachment: string) => Blob | undefined): ImportedNote {
  const blobs = new Map<string, Blob | undefined>();
  const blob = (id: string) => {
    if (!blobs.has(id)) blobs.set(id, file(id));
    return blobs.get(id);
  };
  const media = (id: string, kind: ImportedMedia["kind"], page = 1): ImportedMedia | undefined => {
    const data = blob(id);
    if (!data) return;
    return kind === "pdf" ? { kind, data, page } : { kind, data };
  };

  const pages: ImportedPage[] = nb.pages.map((p) => ({
    width: p.width * SCALE,
    height: p.height * SCALE,
    created_at: p.created ? Math.round(p.created) : undefined,
    background: p.paperPdf ? media(p.paperPdf, "pdf", p.paperPage) : undefined,
    blocks: p.elements.flatMap((e) => blocks(e, media)),
  }));
  return { title: nb.title, pages, warnings: nb.warnings };
}
