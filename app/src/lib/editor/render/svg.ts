import type { Block, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { assertNever } from "../blocks";
import { uncroppedRect } from "../crop";
import { hasPatternLayer, hasPdfLayer, isPatternLayer, isPdfLayer } from "../layers";
import { PAGE_DATE } from "../pageDate";
import { endlessMinHeight, isEndless, pageRect } from "../pageFormats";
import { dotCopies, lineCopies, paperGuides, paperLabels, paperTile } from "../paper";
import { drawnPoints, strokeToPath } from "../svg";
import { layoutText, TEXT_FONT_FAMILY, TEXT_LINE_HEIGHT } from "../text";
import { isHighlight, type Assets, type InkColor } from "./draw";
import { adaptInk, isDarkPaper } from "../inkColor";
import { fillPathData, strokeFill } from "../fills";

/*
 * Vector export. Mirrors `drawBlock`/`drawPaper` in draw.ts, but produces an
 * SVG document instead of pixels, so strokes stay sharp at any size and text
 * stays selectable. Images (and imported PDF pages) are embedded as-is.
 */

export interface SvgOptions {
  /** Draw paper colour, ruling and PDF background. Off: transparent. */
  paper?: boolean;
  /** Only include blocks with these ids. */
  only?: Set<string>;
  /** Output dimensions in CSS pixels (defaults to `area`'s width/height). */
  size?: { width: number; height: number };
  /** Page date label for the top-right margin, when `page_dates` is enabled. */
  dateLabel?: string;
}

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const n = (v: number) => +v.toFixed(2);

function blockSvg(b: Block, assets: Assets, ink: InkColor, darkPaper = false): string {
  switch (b.type) {
    case "Stroke": {
      const opacity = b.opacity < 1 ? ` fill-opacity="${b.opacity}"` : "";
      const blend = b.opacity < 1 ? ` style="mix-blend-mode:${darkPaper ? "screen" : "multiply"}"` : "";
      const f = strokeFill(b);
      const area = f
        ? `<path d="${fillPathData(drawnPoints(b))}" fill="${esc(ink(f.color))}"${f.opacity < 1 ? ` fill-opacity="${n(f.opacity)}"` : ""}/>`
        : "";
      return `${area}<path d="${strokeToPath(b)}" fill="${esc(ink(b.color))}"${opacity}${blend}/>`;
    }
    case "Text": {
      const lh = b.font_size * TEXT_LINE_HEIGHT;
      const { lines, height } = layoutText(b.text, b.width, b.font_size);
      const tspans = lines
        .map((line, i) => `<tspan x="${n(b.x)}" y="${n(b.y + i * lh + lh / 2)}">${esc(line)}</tspan>`)
        .join("");
      const el =
        `<text dominant-baseline="central" xml:space="preserve" fill="${esc(ink(b.color))}" ` +
        `font-size="${b.font_size}" font-family="${esc(TEXT_FONT_FAMILY)}">${tspans}</text>`;
      if (!b.rotation) return el;
      const cx = b.x + b.width / 2;
      const cy = b.y + height / 2;
      return `<g transform="rotate(${n((b.rotation * 180) / Math.PI)} ${n(cx)} ${n(cy)})">${el}</g>`;
    }
    case "Image": {
      const src = assets(b.asset);
      if (!src) return "";
      let body: string;
      if (!b.crop) {
        body = `<image href="${esc(src)}" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}" preserveAspectRatio="none"/>`;
      } else {
        const clipId = `crop-${esc(b.id)}`;
        const full = uncroppedRect(b, b.crop);
        body =
          `<defs><clipPath id="${clipId}"><rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}"/></clipPath></defs>` +
          `<image href="${esc(src)}" x="${n(full.x)}" y="${n(full.y)}" width="${n(full.width)}" height="${n(full.height)}" preserveAspectRatio="none" clip-path="url(#${clipId})"/>`;
      }
      if (!(b.rotation || b.flip_x || b.flip_y)) return body;
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const parts: string[] = [];
      if (b.rotation) parts.push(`rotate(${n((b.rotation * 180) / Math.PI)} ${n(cx)} ${n(cy)})`);
      if (b.flip_x || b.flip_y) {
        const sx = b.flip_x ? -1 : 1;
        const sy = b.flip_y ? -1 : 1;
        parts.push(`translate(${n(cx)} ${n(cy)}) scale(${sx} ${sy}) translate(${n(-cx)} ${n(-cy)})`);
      }
      return `<g transform="${parts.join(" ")}">${body}</g>`;
    }
    default:
      return assertNever(b);
  }
}

function intersect(a: ContentBounds, b: ContentBounds): ContentBounds | null {
  const x0 = Math.max(a.min.x, b.min.x);
  const y0 = Math.max(a.min.y, b.min.y);
  const x1 = Math.min(a.max.x, b.max.x);
  const y1 = Math.min(a.max.y, b.max.y);
  return x1 > x0 && y1 > y0 ? boundsFromRect(x0, y0, x1 - x0, y1 - y0) : null;
}

function paperBaseSvg(page: Page, area: ContentBounds, dateLabel?: string): string {
  const parts = [
    `<rect x="${n(area.min.x)}" y="${n(area.min.y)}" width="${n(area.width)}" height="${n(area.height)}" fill="${esc(page.background_color)}"/>`,
  ];
  if (dateLabel && page.width > 0)
    parts.push(
      `<text x="${n(page.width - PAGE_DATE.right)}" y="${n(PAGE_DATE.top)}" text-anchor="end" font-size="${PAGE_DATE.size}" font-family="sans-serif" fill="${esc(PAGE_DATE.color)}">${esc(dateLabel)}</text>`,
    );
  return parts.join("");
}

function paperPdfSvg(page: Page, assets: Assets): string {
  const bg = page.background_asset && assets(page.background_asset);
  if (!(bg && page.width > 0 && page.height > 0)) return "";
  if (!page.background_crop) {
    return `<image href="${esc(bg)}" x="0" y="0" width="${page.width}" height="${page.height}" preserveAspectRatio="none"/>`;
  }
  const full = uncroppedRect({ x: 0, y: 0, width: page.width, height: page.height }, page.background_crop);
  return (
    `<defs><clipPath id="pdf-crop"><rect x="0" y="0" width="${n(page.width)}" height="${n(page.height)}"/></clipPath></defs>` +
    `<image href="${esc(bg)}" x="${n(full.x)}" y="${n(full.y)}" width="${n(full.width)}" height="${n(full.height)}" preserveAspectRatio="none" clip-path="url(#pdf-crop)"/>`
  );
}

function paperPatternSvg(page: Page, area: ContentBounds): string {
  const parts: string[] = [];
  const c = esc(page.pattern_color);
  const t = paperTile(page.pattern, page.pattern_scale);
  if (t) {
    const tile = [
      ...t.rules.map((y) => `<rect y="${n(y)}" width="${n(t.width)}" height="1" fill="${c}"/>`),
      ...t.columns.map((x) => `<rect x="${n(x)}" width="1" height="${n(t.height)}" fill="${c}"/>`),
      ...lineCopies(t).map(
        ([x1, y1, x2, y2]) => `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${c}" stroke-width="1"/>`,
      ),
      ...dotCopies(t).map(([x, y]) => `<circle cx="${n(x)}" cy="${n(y)}" r="1.5" fill="${c}"/>`),
    ].join("");
    parts.push(
      `<defs><pattern id="paper" patternUnits="userSpaceOnUse" width="${n(t.width)}" height="${n(t.height)}">${tile}</pattern></defs>`,
      `<rect x="${n(area.min.x)}" y="${n(area.min.y)}" width="${n(area.width)}" height="${n(area.height)}" fill="url(#paper)"/>`,
    );
  }
  for (const g of paperGuides(page, area.max.y))
    parts.push(
      `<line x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" stroke="${esc(g.color ?? page.pattern_color)}" stroke-width="${g.weight}"/>`,
    );
  for (const l of paperLabels(page))
    parts.push(
      `<text x="${l.x}" y="${l.y}" font-size="${l.size}"${l.bold ? ' font-weight="600"' : ""} font-family="sans-serif" fill="${esc(l.color ?? page.pattern_color)}">${esc(l.text)}</text>`,
    );

  return parts.join("");
}

/** A standalone SVG document of `area`, `size` CSS pixels big (default: one per content unit). */
export function areaToSvg(
  page: Page,
  assets: Assets,
  area: ContentBounds,
  { paper = true, only, size, dateLabel }: SvgOptions = {},
): string {
  const sheet = isEndless(page)
    ? boundsFromRect(0, 0, page.width, Math.max(area.max.y, endlessMinHeight(page.width)))
    : pageRect(page);
  const paperArea = sheet ? intersect(area, sheet) : area;
  const clip = sheet
    ? `<defs><clipPath id="sheet"><rect x="0" y="0" width="${sheet.width}" height="${sheet.height}"/></clipPath></defs>`
    : "";

  const base =
    paper && paperArea
      ? paperBaseSvg(page, paperArea, dateLabel) +
        (!hasPdfLayer(page.layers) ? paperPdfSvg(page, assets) : "") +
        (!hasPatternLayer(page.layers) ? paperPatternSvg(page, paperArea) : "")
      : "";

  const ink = (c: string) => adaptInk(c, page.background_color);
  const darkPaper = isDarkPaper(page.background_color);
  const layers = page.layers
    .filter((l) => l.visible)
    .map((l) => {
      if (isPdfLayer(l)) return paper && paperArea ? paperPdfSvg(page, assets) : "";
      if (isPatternLayer(l)) return paper && paperArea ? paperPatternSvg(page, paperArea) : "";
      const blocks = l.blocks.filter((b) => !only || only.has(b.id));
      const body = blocks.map((b) => blockSvg(b, assets, ink, darkPaper)).join("");
      // Highlighters blend only within their layer, as in the editor (`drawLayer`).
      return blocks.some(isHighlight) ? `<g style="isolation:isolate">${body}</g>` : body;
    })
    .join("");

  const outW = size?.width ?? area.width;
  const outH = size?.height ?? area.height;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(outW)}" height="${n(outH)}" ` +
    `viewBox="${n(area.min.x)} ${n(area.min.y)} ${n(area.width)} ${n(area.height)}">` +
    base +
    clip +
    `<g${sheet ? ' clip-path="url(#sheet)"' : ""}>${layers}</g></svg>`
  );
}
