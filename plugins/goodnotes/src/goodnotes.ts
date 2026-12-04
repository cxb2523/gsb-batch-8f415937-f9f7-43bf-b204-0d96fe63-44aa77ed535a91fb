import { bv41, bytes, delimited, f32, f64, num, pb, str, sub, tpl, uf, type Pb, type TplValue } from "./binary.ts";
import { parseRtf } from "./rtf.ts";
import type { Zip } from "./zip.ts";

/*
 * Reads a GoodNotes notebook into plain data, in GoodNotes' own units
 * (1 unit = 6/11 PDF point, origin top-left). `convert.ts` maps that to
 * RedNotes. Field numbers follow the reverse-engineered format notes in
 * FORMAT.md.
 */

export type Rgba = [number, number, number, number];
export interface Pt {
  x: number;
  y: number;
}
/** A centre-line point; `w` is a width or width factor where the format has one. */
export interface PathPoint extends Pt {
  w?: number;
}

export interface GnStroke {
  type: "stroke";
  /** Geometry variant: 0 = constant width (A), 5 = pressure pen (B), 1 = outlined pen (C). */
  tool: number;
  highlighter: boolean;
  color: Rgba;
  width: number;
  /** A move-to and quadratic segments ([control, end]), offset already added. */
  start?: PathPoint;
  quads: [PathPoint, PathPoint][];
  /** A recognised line or polygon instead of ink. */
  vector?: { line?: Pt[]; polygon?: Pt[] };
}

export interface GnImage {
  type: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  attachment: string;
  /** 1 = raster image, 3 = PDF (its first page is shown). */
  media: number;
}

export interface GnText {
  text: string;
  color?: Rgba;
  /** The laid-out size of the text, when GoodNotes stored it. */
  size?: Pt;
  /** In GoodNotes units, when the text says. */
  fontSize?: number;
}

export interface GnShape {
  type: "shape";
  geometry?: "rect" | "ellipse";
  origin: Pt;
  size?: Pt;
  fill?: Rgba;
  strokeWidth: number;
  strokeColor?: Rgba;
  text?: GnText;
}

export interface GnSticky {
  type: "sticky";
  origin: Pt;
  size?: Pt;
  color: Rgba;
  text?: GnText;
}

export interface GnConnector {
  type: "connector";
  /** A quadratic curve (start, control, end) or a polyline. */
  curve?: [Pt, Pt, Pt];
  points: Pt[];
  strokeWidth: number;
  strokeColor?: Rgba;
}

/** An older text box (kind 8): RTF text in a frame. */
export interface GnTextBox {
  type: "textbox";
  /** Where the text sits: the frame less its padding. */
  x: number;
  y: number;
  width: number;
  text: GnText;
}

export type GnElement = GnStroke | GnImage | GnShape | GnSticky | GnConnector | GnTextBox;

export interface GnPage {
  id: string;
  created?: number;
  width: number;
  height: number;
  /** Attachment id of the paper PDF (the template), shown stretched over the page. */
  paperPdf?: string;
  /** The page of that PDF (1-based); a template made from an imported PDF names one. */
  paperPage: number;
  /** Drawing order, bottom first; deleted elements left out. */
  elements: GnElement[];
}

export interface GnNotebook {
  title: string;
  pages: GnPage[];
  /** Attachment id -> path in the archive. */
  attachments: Map<string, string>;
  /** What was left out, for the person importing. */
  warnings: string[];
}

// GoodNotes' A4, used when a page names no template.
const A4: Pt = { x: 1091.3466796875, y: 1543.4649658203125 };

const point = (m: Pb | undefined): Pt => ({ x: f32(m, 1), y: f32(m, 2) });
const rgba = (m: Pb | undefined): Rgba => [f32(m, 1), f32(m, 2), f32(m, 3), f32(m, 4)];

/** The page's content file is named by its id plus one, as a 128-bit number. */
export function contentId(pageId: string): string {
  const hex = ((BigInt(`0x${pageId.replace(/-/g, "")}`) + 1n) % (1n << 128n)).toString(16).padStart(32, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toUpperCase();
}

/** `index.*.pb`: id -> path. */
async function index(zip: Zip, name: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!zip.has(name)) return out;
  for (const rec of delimited(await zip.read(name))) {
    const m = pb(rec);
    out.set(str(m, 1), str(m, 2));
  }
  return out;
}

export async function readNotebook(zip: Zip): Promise<GnNotebook> {
  if (!zip.has("index.events.pb")) throw new Error("not a GoodNotes notebook (no index.events.pb)");

  let title = "";
  const templates = new Map<string, { pdf: string; page: number; size: Pt }>();
  const pages = new Map<string, { template: string; order: string; created?: number }>();

  // An operation log: later events for the same object override the fields they carry.
  for (const rec of delimited(await zip.read("index.events.pb"))) {
    const x = pb(rec);
    for (const [type, values] of x) {
      if (type === 1) continue;
      const p = pb(values[0] as Uint8Array);
      if (type === 30) {
        title = str(sub(p, 2), 1) || title;
      } else if (type === 2) {
        const id = str(p, 2);
        const old = templates.get(id);
        templates.set(id, {
          pdf: str(p, 4) || old?.pdf || "",
          page: num(p, 5) || old?.page || 1,
          size: p.has(8) ? point(sub(p, 8)) : (old?.size ?? A4),
        });
      } else if (type === 54) {
        const id = str(p, 2);
        const old = pages.get(id);
        pages.set(id, {
          template: str(sub(p, 3), 1) || old?.template || "",
          order: str(sub(p, 4), 1) || old?.order || "",
          created: f64(p, 10) ?? old?.created,
        });
      }
    }
  }

  const notes = await index(zip, "index.notes.pb");
  const attachments = await index(zip, "index.attachments.pb");

  const out: GnPage[] = [];
  const skipped = new Map<string, number>();
  // Order keys sort byte-wise (plain string order for their ASCII characters).
  const ordered = [...pages].sort(([, a], [, b]) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  for (const [id, page] of ordered) {
    const content = contentId(id);
    const path = notes.get(content) ?? `notes/${content}`;
    const template = templates.get(page.template);
    const size = template?.size ?? A4;
    out.push({
      id,
      created: page.created,
      width: size.x,
      height: size.y,
      paperPdf: template?.pdf || undefined,
      paperPage: template?.page ?? 1,
      elements: zip.has(path) ? parsePage(await zip.read(path), skipped) : [],
    });
  }
  const warnings = [...skipped].map(([what, n]) => `${n} ${n === 1 ? "element" : "elements"} left out (${what})`);
  return { title, pages: out, attachments, warnings };
}

type ZKey = [number, number, number];

/**
 * The z-order key: `{1: {index, nonce, sub}}` in field 7 (field 5 for
 * images). Older text boxes keep something else there and have none.
 */
function zKey(kind: number, b: Pb): ZKey | undefined {
  try {
    const zm = sub(sub(b, kind === 1 ? 5 : 7), 1);
    if (!zm || ![1, 2, 3].every((f) => !zm.has(f) || typeof zm.get(f)![0] === "number")) return;
    return [num(zm, 1), num(zm, 3), num(zm, 2)];
  } catch {
    return;
  }
}

const KINDS: Record<number, string> = { 1: "image", 7: "ink", 8: "text box", 20: "sticky note", 21: "shape", 22: "line" };

/**
 * One page's element log: header and body records, in no particular order.
 * An element that cannot be read is counted in `skipped` (by kind) and
 * left out, rather than failing the whole notebook.
 */
export function parsePage(data: Uint8Array, skipped = new Map<string, number>()): GnElement[] {
  const deleted = new Set<string>();
  // Creation order from the headers, for elements without a z-order key.
  const seq = new Map<string, number>();
  const bodies = new Map<string, { z?: ZKey; element: GnElement | null }>();
  const skip = (what: string) => skipped.set(what, (skipped.get(what) ?? 0) + 1);
  for (const rec of delimited(data)) {
    const x = pb(rec);
    const id = str(x, 1);
    if (x.has(8) && id.length === 36) {
      // A tombstone; the reference reader treats any value as one.
      if (x.has(3)) deleted.add(id);
      seq.set(id, num(x, 9));
      continue;
    }
    if (x.size !== 1) continue;
    const [[kind, raw]] = x;
    if (!(raw[0] instanceof Uint8Array)) continue;
    try {
      const b = pb(raw[0]);
      const el = element(kind, b);
      if (el === undefined) skip(`unknown kind ${kind}`);
      // Later records of the same element replace earlier ones.
      bodies.set(str(b, 1), { z: zKey(kind, b), element: el ?? null });
    } catch {
      skip(`unreadable ${KINDS[kind] ?? `kind ${kind}`}`);
    }
  }
  return [...bodies]
    .filter(([id, e]) => e.element && !deleted.has(id))
    .map(([id, e]) => ({ z: e.z, seq: seq.get(id) ?? 0, element: e.element! }))
    .sort((a, b) =>
      a.z && b.z ? a.z[0] - b.z[0] || a.z[1] - b.z[1] || a.z[2] - b.z[2] : a.seq - b.seq,
    )
    .map((e) => e.element);
}

/** The element; null for one that draws nothing; undefined for a kind this reader does not know. */
function element(kind: number, b: Pb): GnElement | null | undefined {
  switch (kind) {
    case 7:
      return num(b, 14) === 1 ? null : stroke(b);
    case 1: {
      const frame = sub(b, 2);
      const o = point(sub(frame, 1));
      const s = point(sub(frame, 2));
      return { type: "image", x: o.x, y: o.y, width: s.x, height: s.y, attachment: str(b, 4), media: num(b, 6) };
    }
    case 21:
      return shape(b);
    case 20: {
      const t = sub(b, 20);
      return { type: "sticky", origin: point(sub(t, 1)), size: sizing(sub(b, 21)), color: rgba(sub(b, 30)), text: richText(sub(b, 31)) };
    }
    case 22:
      return connector(b);
    case 8:
      return textBox(b);
    default:
      return undefined;
  }
}

/** Kind 8: field 2 is the frame, field 3 the text area inside it, field 6 the text as RTF. */
function textBox(b: Pb): GnTextBox | null {
  const rtf = bytes(b, 6);
  if (!rtf) return null;
  const parsed = parseRtf(new TextDecoder("latin1").decode(rtf));
  if (!parsed.text.trim()) return null;
  const area = sub(b, 3) ?? sub(b, 2);
  const o = point(sub(area, 1));
  const s = point(sub(area, 2));
  const c = parsed.color;
  return {
    type: "textbox",
    x: o.x,
    y: o.y,
    width: s.x,
    text: {
      text: parsed.text,
      size: s,
      fontSize: parsed.fontSize,
      color: c && [c[0] / 255, c[1] / 255, c[2] / 255, 1],
    },
  };
}

function stroke(b: Pb): GnStroke | null {
  const off = b.has(6) ? point(sub(b, 6)) : { x: 0, y: 0 };
  const s: GnStroke = {
    type: "stroke",
    tool: num(b, 3),
    highlighter: num(b, 5) === 1,
    color: rgba(sub(b, 4)),
    width: 0,
    quads: [],
  };
  const geometry = bytes(b, 2);
  if (geometry?.length) Object.assign(s, strokeGeometry(geometry));
  const shift = (p: PathPoint): PathPoint => ({ ...p, x: p.x + off.x, y: p.y + off.y });
  if (s.start) s.start = shift(s.start);
  s.quads = s.quads.map(([c, e]) => [shift(c), shift(e)]);

  const vec = sub(b, 9);
  if (vec?.size) {
    const line = sub(vec, 1);
    const polygon = sub(vec, 2);
    s.vector = {
      line: line?.get(1)?.map((p) => point(pb(p as Uint8Array))).map(shift),
      polygon: polygon && [...polygon.keys()].sort((a, c) => a - c).map((k) => shift(point(sub(polygon, k)))),
    };
    if (vec.has(15)) s.width = f32(vec, 15);
  }
  if (!s.start && !s.vector?.line?.length && !s.vector?.polygon?.length) return null;
  return s;
}

const floats = (v: TplValue | undefined): number[] => (Array.isArray(v) ? v.map(uf) : []);
const arr = (v: TplValue | undefined): TplValue[] => (Array.isArray(v) ? v : []);

/** Stroke geometry: a bv41-compressed tpl image in one of three formats. */
export function strokeGeometry(blob: Uint8Array): Pick<GnStroke, "width" | "start" | "quads"> {
  const { fmt, values: V } = tpl(bv41(blob));
  const quads: [PathPoint, PathPoint][] = [];

  if (fmt.startsWith("vuA(v)A(S(uu))A(S(uuuu))")) {
    // A: constant width.
    const [x, y] = floats(arr(V[3])[0]);
    for (const seg of arr(V[4])) {
      const [cx, cy, ex, ey] = floats(seg);
      quads.push([{ x: cx, y: cy }, { x: ex, y: ey }]);
    }
    return { width: uf(V[1]), start: arr(V[3]).length ? { x, y } : undefined, quads };
  }

  if (fmt.startsWith("vuA(v)A(S(uuuuu))")) {
    // B: points (x, y, ?, ?, width factor); each segment starts with a seed.
    const s = floats(arr(V[3])[0]);
    for (const seg of arr(V[4])) {
      const p = floats(seg).slice(1);
      quads.push([
        { x: p[0], y: p[1], w: p[4] },
        { x: p[5], y: p[6], w: p[9] },
      ]);
    }
    return { width: uf(V[1]), start: s.length ? { x: s[0], y: s[1], w: s[4] } : undefined, quads };
  }

  if (fmt.startsWith("vA(v)A(u)A(u)")) {
    // C: points (x, y, width) plus `k` extra values each; an outline we do not need.
    const types = arr(V[1]);
    const s = floats(V[2]);
    const q = floats(V[3]);
    const k = Math.max(0, s.length - 3);
    const stride = k ? 6 + 3 * k : 6;
    for (let j = 0; j < types.length - 1; j++) {
      const p = q.slice(j * stride, j * stride + 6);
      if (p.length < 6) break;
      quads.push([
        { x: p[0], y: p[1], w: p[2] },
        { x: p[3], y: p[4], w: p[5] },
      ]);
    }
    return { width: s[2] ?? 0, start: s.length >= 3 ? { x: s[0], y: s[1], w: s[2] } : undefined, quads };
  }

  throw new Error(`a stroke format this importer does not know (${fmt})`);
}

/** Shape and sticky sizing: a fixed size, or the size an auto-sized box has. */
function sizing(g: Pb | undefined): Pt | undefined {
  if (!g) return;
  if (g.has(1)) return point(sub(g, 1));
  if (g.has(2)) return point(sub(g, 2));
  if (g.has(3)) {
    const a = sub(g, 3);
    return { x: f32(a, 1), y: f32(a, 3) };
  }
}

function shape(b: Pb): GnShape {
  const geom = sub(b, 22);
  const style = sub(b, 31);
  return {
    type: "shape",
    geometry: geom?.has(1) ? "rect" : geom?.has(2) ? "ellipse" : undefined,
    origin: point(sub(sub(b, 20), 1)),
    size: sizing(sub(b, 21)),
    fill: b.has(30) ? rgba(sub(sub(sub(b, 30), 1), 1)) : undefined,
    strokeWidth: f32(style, 1),
    strokeColor: style?.has(3) ? rgba(sub(sub(style, 3), 1)) : undefined,
    text: richText(sub(b, 32)),
  };
}

function richText(rt: Pb | undefined): GnText | undefined {
  const compressed = bytes(sub(rt, 1), 2);
  if (!compressed) return;
  const attributed = sub(pb(bv41(compressed)), 1);
  const text = str(attributed, 1);
  if (!text.trim()) return;
  const attrs = sub(attributed, 2);
  return {
    text,
    color: attrs?.has(3) ? rgba(sub(attrs, 3)) : undefined,
    size: rt?.has(2) ? point(sub(rt, 2)) : undefined,
  };
}

function connector(b: Pb): GnConnector | null {
  const style = sub(b, 32);
  const c: GnConnector = {
    type: "connector",
    points: [],
    strokeWidth: f32(style, 1),
    strokeColor: style?.has(3) ? rgba(sub(sub(style, 3), 1)) : undefined,
  };
  const curve = sub(b, 21);
  if (curve) {
    // An end attached to a shape has no point of its own; the cached position (field 2) stands in.
    const end = (m: Pb | undefined) => (m?.has(1) ? point(sub(m, 1)) : curve.has(2) ? point(sub(curve, 2)) : undefined);
    const start = end(sub(curve, 1));
    const stop = end(sub(curve, 3));
    if (!start || !stop) return null;
    const ctrl = curve.has(5) ? point(sub(sub(curve, 5), 2)) : { x: (start.x + stop.x) / 2, y: (start.y + stop.y) / 2 };
    c.curve = [start, ctrl, stop];
    c.points = [start, stop];
    return c;
  }
  const line = sub(b, 20);
  if (!line) return null;
  const endpoint = (m: Pb | undefined) => (m?.has(1) ? [point(sub(m, 1))] : []);
  c.points = [
    ...endpoint(sub(line, 1)),
    ...(line.get(2) ?? []).map((p) => point(pb(p as Uint8Array))),
    ...endpoint(sub(line, 3)),
  ];
  return c.points.length >= 2 ? c : null;
}
