import type { Block, CropRect, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { assertNever } from "../blocks";
import { strokeFill } from "../fills";
import { adaptInk, isDarkPaper } from "../inkColor";
import { hasPatternLayer, hasPdfLayer, isPatternLayer, isPdfLayer } from "../layers";
import { PAGE_DATE } from "../pageDate";
import { endlessMinHeight, isEndless, pageRect } from "../pageFormats";
import { dotCopies, lineCopies, paperGuides, paperLabels, paperTile } from "../paper";
import { isHighlight, type Assets, type InkColor } from "../render/draw";
import { loadImage } from "../render/images";
import { drawnPoints, strokeToPath } from "../svg";
import { layoutText, textFont, TEXT_LINE_HEIGHT } from "../text";
import type { PdfExtGState, PdfForm, PdfImageXObject, VectorPdfPage } from "./pdfWriter";

const n = (v: number) => +v.toFixed(3);

/** Parses #rgb, #rrggbb, or rgb(r, g, b) into normalized [0..1] RGB components. */
export function parseCssColor(color: string): [number, number, number] {
  const c = color.trim();
  if (c.startsWith("#")) {
    const hex = c.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16) / 255,
        parseInt(hex[1] + hex[1], 16) / 255,
        parseInt(hex[2] + hex[2], 16) / 255,
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
      ];
    }
  }
  const m = c.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) return [+m[1] / 255, +m[2] / 255, +m[3] / 255];
  return [0, 0, 0];
}

function rgbFill(color: string): string {
  const [r, g, b] = parseCssColor(color);
  return `${n(r)} ${n(g)} ${n(b)} rg`;
}

function rgbStroke(color: string): string {
  const [r, g, b] = parseCssColor(color);
  return `${n(r)} ${n(g)} ${n(b)} RG`;
}

/**
 * Converts our SVG stroke outline path (`M x y Q cx cy x1 y1 ... Z`) into PDF
 * path operators (`m`, cubic `c`, `h`). Quadratic Bezier (P0, Q, P1) converts
 * exactly to cubic (P0, P0 + 2/3*(Q-P0), P1 + 2/3*(Q-P1), P1).
 */
export function svgPathToPdf(d: string): string {
  if (!d) return "";
  const tokens = d.trim().split(/\s+/);
  const ops: string[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let cmd = "";
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === "M" || t === "L" || t === "Q" || t === "Z") {
      cmd = t;
      i++;
      if (cmd === "Z") {
        ops.push("h");
        continue;
      }
    }
    if (cmd === "M") {
      const x = Number(tokens[i++]);
      const y = Number(tokens[i++]);
      ops.push(`${n(x)} ${n(y)} m`);
      cx = x;
      cy = y;
      cmd = "L";
    } else if (cmd === "L") {
      const x = Number(tokens[i++]);
      const y = Number(tokens[i++]);
      ops.push(`${n(x)} ${n(y)} l`);
      cx = x;
      cy = y;
    } else if (cmd === "Q") {
      const qx = Number(tokens[i++]);
      const qy = Number(tokens[i++]);
      const x1 = Number(tokens[i++]);
      const y1 = Number(tokens[i++]);
      const c1x = cx + (2 / 3) * (qx - cx);
      const c1y = cy + (2 / 3) * (qy - cy);
      const c2x = x1 + (2 / 3) * (qx - x1);
      const c2y = y1 + (2 / 3) * (qy - y1);
      ops.push(`${n(c1x)} ${n(c1y)} ${n(c2x)} ${n(c2y)} ${n(x1)} ${n(y1)} c`);
      cx = x1;
      cy = y1;
    } else {
      i++;
    }
  }
  return ops.join("\n");
}

function isWinAnsi(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) continue;
    return false;
  }
  return true;
}

function escapePdfText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function intersect(a: ContentBounds, b: ContentBounds): ContentBounds | null {
  const x0 = Math.max(a.min.x, b.min.x);
  const y0 = Math.max(a.min.y, b.min.y);
  const x1 = Math.min(a.max.x, b.max.x);
  const y1 = Math.min(a.max.y, b.max.y);
  return x1 > x0 && y1 > y0 ? boundsFromRect(x0, y0, x1 - x0, y1 - y0) : null;
}

const MAX_IMG_DIM = 4096;

async function encodeImageXObject(
  name: string,
  img: HTMLImageElement,
  crop?: CropRect | null,
  flipX = false,
  flipY = false,
): Promise<PdfImageXObject | null> {
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (!nw || !nh) return null;

  const sx = crop ? crop.x * nw : 0;
  const sy = crop ? crop.y * nh : 0;
  const sw = crop ? crop.width * nw : nw;
  const sh = crop ? crop.height * nh : nh;

  const scale = Math.min(1, MAX_IMG_DIM / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  if (flipX || flipY) {
    ctx.translate(flipX ? w : 0, flipY ? h : 0);
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

  // Check if any pixel has transparency; if so, extract an 8-bit alpha SMask
  // and composite over white for the JPEG RGB stream.
  let alpha: Uint8Array | undefined;
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    let hasAlpha = false;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 255) {
        hasAlpha = true;
        break;
      }
    }
    if (hasAlpha) {
      alpha = new Uint8Array(w * h);
      for (let i = 0, p = 3; i < alpha.length; i++, p += 4) alpha[i] = data[p];
      // Composite over white so JPEG doesn't get black fringes around transparent edges.
      ctx.save();
      ctx.resetTransform();
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  } catch {
    // Tainted canvas fallback: skip SMask.
  }

  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.92));
  if (!blob) return null;
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  return { name, jpeg, pixelWidth: w, pixelHeight: h, alpha };
}

function drawCircleOps(cx: number, cy: number, r: number): string {
  const k = r * 0.55228475;
  return [
    `${n(cx + r)} ${n(cy)} m`,
    `${n(cx + r)} ${n(cy + k)} ${n(cx + k)} ${n(cy + r)} ${n(cx)} ${n(cy + r)} c`,
    `${n(cx - k)} ${n(cy + r)} ${n(cx - r)} ${n(cy + k)} ${n(cx - r)} ${n(cy)} c`,
    `${n(cx - r)} ${n(cy - k)} ${n(cx - k)} ${n(cy - r)} ${n(cx)} ${n(cy - r)} c`,
    `${n(cx + k)} ${n(cy - r)} ${n(cx + r)} ${n(cy - k)} ${n(cx + r)} ${n(cy)} c`,
    "h f",
  ].join("\n");
}

export interface VectorPdfPageOptions {
  paper: boolean;
  only?: Set<string>;
  dateLabel?: string;
  /** Output page size in PDF points (1/72 inch). */
  widthPt: number;
  heightPt: number;
}

/**
 * Renders one export job as a `VectorPdfPage` (vector strokes, fills, paper
 * ruling, selectable text, and embedded JPEG/SMask images).
 */
export async function buildVectorPdfPage(
  page: Page,
  assets: Assets,
  area: ContentBounds,
  opts: VectorPdfPageOptions,
): Promise<VectorPdfPage> {
  const pageOps: string[] = [];
  /** Where drawing goes: the page, or the form of a layer drawn apart. */
  let ops = pageOps;
  const images: PdfImageXObject[] = [];
  const forms: PdfForm[] = [];
  const gStates: PdfExtGState[] = [];
  const gsMap = new Map<string, string>();
  let usesFont = false;

  const getGs = (alpha: number, blendMode: "Normal" | "Multiply" | "Screen" = "Normal") => {
    const key = `${n(alpha)}|${blendMode}`;
    let name = gsMap.get(key);
    if (!name) {
      name = `GS${gStates.length}`;
      gsMap.set(key, name);
      gStates.push({ name, fillAlpha: alpha, strokeAlpha: alpha, blendMode });
    }
    return name;
  };

  // Fill solid white when paper is off (PDF has no page transparency).
  if (!opts.paper) {
    ops.push(`1 1 1 rg 0 0 ${n(opts.widthPt)} ${n(opts.heightPt)} re f`);
  }

  // Transform content coordinates (y-down) into PDF points (y-up).
  const sx = opts.widthPt / area.width;
  const sy = opts.heightPt / area.height;
  const tx = -area.min.x * sx;
  const ty = opts.heightPt + area.min.y * sy;
  ops.push("q");
  ops.push(`${n(sx)} 0 0 ${n(-sy)} ${n(tx)} ${n(ty)} cm`);

  const sheet = isEndless(page)
    ? boundsFromRect(0, 0, page.width, Math.max(area.max.y, endlessMinHeight(page.width)))
    : pageRect(page);
  const paperArea = sheet ? intersect(area, sheet) : area;

  const drawPdfBg = async () => {
    if (!(opts.paper && paperArea && page.background_asset && page.width > 0 && page.height > 0)) return;
    const img = await loadImage(assets(page.background_asset));
    if (!img) return;
    const name = `Im${images.length}`;
    const xobj = await encodeImageXObject(name, img, page.background_crop);
    if (!xobj) return;
    images.push(xobj);
    // In y-down content space, flip locally so the PDF image XObject draws right-side up.
    ops.push(`q ${n(page.width)} 0 0 ${n(-page.height)} 0 ${n(page.height)} cm /${name} Do Q`);
  };

  const drawPattern = () => {
    if (!(opts.paper && paperArea)) return;
    const tile = paperTile(page.pattern, page.pattern_scale);
    if (tile) {
      ops.push("q");
      ops.push(`${n(paperArea.min.x)} ${n(paperArea.min.y)} ${n(paperArea.width)} ${n(paperArea.height)} re W n`);
      const x0 = Math.floor(paperArea.min.x / tile.width) * tile.width;
      const y0 = Math.floor(paperArea.min.y / tile.height) * tile.height;
      ops.push(rgbStroke(page.pattern_color));
      ops.push("1 w");
      if (tile.rules.length) {
        for (let y = y0; y <= paperArea.max.y; y += tile.height) {
          for (const r of tile.rules) {
            const yy = y + r;
            if (yy >= paperArea.min.y && yy <= paperArea.max.y) {
              ops.push(`${n(paperArea.min.x)} ${n(yy)} m ${n(paperArea.max.x)} ${n(yy)} l S`);
            }
          }
        }
      }
      if (tile.columns.length) {
        for (let x = x0; x <= paperArea.max.x; x += tile.width) {
          for (const c of tile.columns) {
            const xx = x + c;
            if (xx >= paperArea.min.x && xx <= paperArea.max.x) {
              ops.push(`${n(xx)} ${n(paperArea.min.y)} m ${n(xx)} ${n(paperArea.max.y)} l S`);
            }
          }
        }
      }
      const lines = lineCopies(tile);
      if (lines.length) {
        for (let y = y0; y <= paperArea.max.y; y += tile.height) {
          for (let x = x0; x <= paperArea.max.x; x += tile.width) {
            for (const [x1, y1, x2, y2] of lines) {
              ops.push(`${n(x + x1)} ${n(y + y1)} m ${n(x + x2)} ${n(y + y2)} l S`);
            }
          }
        }
      }
      const dots = dotCopies(tile);
      if (dots.length) {
        ops.push(rgbFill(page.pattern_color));
        for (let y = y0; y <= paperArea.max.y; y += tile.height) {
          for (let x = x0; x <= paperArea.max.x; x += tile.width) {
            for (const [dx, dy] of dots) {
              const px = x + dx;
              const py = y + dy;
              if (px >= paperArea.min.x && px <= paperArea.max.x && py >= paperArea.min.y && py <= paperArea.max.y) {
                ops.push(drawCircleOps(px, py, 1.5));
              }
            }
          }
        }
      }
      ops.push("Q");
    }

    for (const g of paperGuides(page, paperArea.max.y)) {
      ops.push(
        `q ${rgbStroke(g.color ?? page.pattern_color)} ${n(g.weight)} w ${n(g.x1)} ${n(g.y1)} m ${n(g.x2)} ${n(g.y2)} l S Q`,
      );
    }

    for (const l of paperLabels(page)) {
      if (!isWinAnsi(l.text)) continue;
      usesFont = true;
      ops.push(
        `q ${rgbFill(l.color ?? page.pattern_color)} BT /F1 ${n(l.size)} Tf 1 0 0 -1 ${n(l.x)} ${n(l.y)} Tm (${escapePdfText(l.text)}) Tj ET Q`,
      );
    }
  };

  if (opts.paper && paperArea) {
    ops.push(`${rgbFill(page.background_color)} ${n(paperArea.min.x)} ${n(paperArea.min.y)} ${n(paperArea.width)} ${n(paperArea.height)} re f`);
    if (opts.dateLabel && page.width > 0 && isWinAnsi(opts.dateLabel)) {
      usesFont = true;
      const approxWidth = opts.dateLabel.length * PAGE_DATE.size * 0.52;
      const dx = page.width - PAGE_DATE.right - approxWidth;
      ops.push(
        `q ${rgbFill(PAGE_DATE.color)} BT /F1 ${n(PAGE_DATE.size)} Tf 1 0 0 -1 ${n(dx)} ${n(PAGE_DATE.top)} Tm (${escapePdfText(opts.dateLabel)}) Tj ET Q`,
      );
    }
    if (!hasPdfLayer(page.layers)) await drawPdfBg();
    if (!hasPatternLayer(page.layers)) drawPattern();
  }

  if (sheet) {
    ops.push(`${n(sheet.min.x)} ${n(sheet.min.y)} ${n(sheet.width)} ${n(sheet.height)} re W n`);
  }

  const ink: InkColor = (c) => adaptInk(c, page.background_color);
  const darkPaper = isDarkPaper(page.background_color);

  const drawBlockPdf = async (b: Block) => {
    switch (b.type) {
      case "Stroke": {
        const f = strokeFill(b);
        if (f && b.points.length >= 3) {
          ops.push("q");
          if (f.opacity < 1) ops.push(`/${getGs(f.opacity, "Normal")} gs`);
          ops.push(rgbFill(ink(f.color)));
          // The same drawn points as the outline, or fill and edge drift apart.
          const pts = drawnPoints(b)
            .map((p, i) => `${n(p.x)} ${n(p.y)} ${i === 0 ? "m" : "l"}`)
            .join("\n");
          ops.push(`${pts}\nh f`);
          ops.push("Q");
        }
        const pathOps = svgPathToPdf(strokeToPath(b));
        if (!pathOps) return;
        ops.push("q");
        if (b.opacity < 1) {
          ops.push(`/${getGs(b.opacity, darkPaper ? "Screen" : "Multiply")} gs`);
        }
        ops.push(rgbFill(ink(b.color)));
        ops.push(`${pathOps}\nf`);
        ops.push("Q");
        return;
      }
      case "Text": {
        const { lines, height } = layoutText(b.text, b.width, b.font_size);
        const lh = b.font_size * TEXT_LINE_HEIGHT;
        const lead = (lh - b.font_size) / 2;
        if (lines.every(isWinAnsi)) {
          usesFont = true;
          ops.push("q");
          if (b.rotation) {
            const cx = b.x + b.width / 2;
            const cy = b.y + height / 2;
            const cos = Math.cos(b.rotation);
            const sin = Math.sin(b.rotation);
            ops.push(`1 0 0 1 ${n(cx)} ${n(cy)} cm ${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} 0 0 cm 1 0 0 1 ${n(-cx)} ${n(-cy)} cm`);
          }
          ops.push(rgbFill(ink(b.color)));
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (!line) continue;
            // Approximate baseline inside the line box (~0.82 * fontSize below top).
            const baselineY = b.y + lead + i * lh + b.font_size * 0.82;
            ops.push(
              `BT /F1 ${n(b.font_size)} Tf 1 0 0 -1 ${n(b.x)} ${n(baselineY)} Tm (${escapePdfText(line)}) Tj ET`,
            );
          }
          ops.push("Q");
        } else {
          // Non-WinAnsi Unicode fallback: rasterize just this text box cleanly.
          const pad = 4;
          const scale = 2;
          const cw = Math.max(1, Math.ceil((b.width + pad * 2) * scale));
          const ch = Math.max(1, Math.ceil((height + pad * 2) * scale));
          const canvas = document.createElement("canvas");
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.scale(scale, scale);
            ctx.font = textFont(b.font_size);
            ctx.fillStyle = ink(b.color);
            ctx.textBaseline = "top";
            lines.forEach((line, i) => ctx.fillText(line, pad, pad + lead + i * lh));
            const img = new Image();
            img.src = canvas.toDataURL("image/png");
            await new Promise<void>((res) => {
              img.onload = () => res();
              img.onerror = () => res();
            });
            const name = `Im${images.length}`;
            const xobj = await encodeImageXObject(name, img);
            if (xobj) {
              images.push(xobj);
              ops.push("q");
              if (b.rotation) {
                const cx = b.x + b.width / 2;
                const cy = b.y + height / 2;
                const cos = Math.cos(b.rotation);
                const sin = Math.sin(b.rotation);
                ops.push(`1 0 0 1 ${n(cx)} ${n(cy)} cm ${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} 0 0 cm 1 0 0 1 ${n(-cx)} ${n(-cy)} cm`);
              }
              const bx = b.x - pad;
              const by = b.y - pad;
              const bw = b.width + pad * 2;
              const bh = height + pad * 2;
              ops.push(`${n(bw)} 0 0 ${n(-bh)} ${n(bx)} ${n(by + bh)} cm /${name} Do`);
              ops.push("Q");
            }
          }
        }
        return;
      }
      case "Image": {
        const img = await loadImage(assets(b.asset));
        if (!img) return;
        const name = `Im${images.length}`;
        const xobj = await encodeImageXObject(name, img, b.crop, !!b.flip_x, !!b.flip_y);
        if (!xobj) return;
        images.push(xobj);
        ops.push("q");
        if (b.rotation) {
          const cx = b.x + b.width / 2;
          const cy = b.y + b.height / 2;
          const cos = Math.cos(b.rotation);
          const sin = Math.sin(b.rotation);
          ops.push(`1 0 0 1 ${n(cx)} ${n(cy)} cm ${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} 0 0 cm 1 0 0 1 ${n(-cx)} ${n(-cy)} cm`);
        }
        ops.push(`${n(b.width)} 0 0 ${n(-b.height)} ${n(b.x)} ${n(b.y + b.height)} cm /${name} Do`);
        ops.push("Q");
        return;
      }
      default:
        assertNever(b);
    }
  };

  for (const l of page.layers) {
    if (!l.visible) continue;
    if (isPdfLayer(l)) {
      await drawPdfBg();
      continue;
    }
    if (isPatternLayer(l)) {
      drawPattern();
      continue;
    }
    const blocks = opts.only ? l.blocks.filter((b) => opts.only!.has(b.id)) : l.blocks;
    // Highlighters blend only within their layer, as in the editor: such a
    // layer is an isolated transparency group.
    const isolate = blocks.some(isHighlight);
    if (isolate) ops = [];
    for (const b of blocks) {
      await drawBlockPdf(b);
    }
    if (isolate) {
      const name = `Fm${forms.length}`;
      forms.push({ name, bbox: [area.min.x, area.min.y, area.max.x, area.max.y], content: ops.join("\n") });
      ops = pageOps;
      ops.push(`/${name} Do`);
    }
  }

  ops.push("Q");

  return {
    width: opts.widthPt,
    height: opts.heightPt,
    content: ops.join("\n"),
    images,
    gStates,
    forms,
    usesFont,
  };
}
