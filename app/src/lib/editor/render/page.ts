import { encodeCanvas } from "#lib/util/encode.ts";
import type { NoteData, Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, padBounds, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { contentBounds, endlessBounds, endlessMinHeight, isEndless, pageRect } from "../pageFormats";
import { hasPatternLayer, hasPdfLayer, isPatternLayer, isPdfLayer } from "../layers";
import { drawLayer, drawPaperBase, drawPaperPattern, drawPaperPdf, type Assets } from "./draw";
import { adaptInk, isDarkPaper } from "../inkColor";
import { loadImage } from "./images";
import { pageDateLabel } from "../pageDate";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";

/** Margin around the drawing when exporting an infinite page. */
const CONTENT_MARGIN = 24;

/**
 * The area of a page that gets rendered: the sheet for a fixed page, the
 * grown vertical sheet for an endless page, the drawing plus a margin for
 * a 2D infinite one, or `null` for an empty 2D infinite page.
 */
export function pageArea(page: Page): ContentBounds | null {
  if (isEndless(page)) return endlessBounds(page, CONTENT_MARGIN);
  const rect = pageRect(page);
  if (rect) return rect;
  const content = contentBounds(page.layers);
  return content ? padBounds(content, CONTENT_MARGIN) : null;
}

/** Decodes every image the page uses, so the render is complete. */
async function preload(page: Page, assets: Assets) {
  const ids = new Set<string>();
  if (page.background_asset) ids.add(page.background_asset);
  for (const l of page.layers)
    for (const b of l.blocks) if (b.type === "Image") ids.add(b.asset);
  await Promise.all([...ids].map((id) => loadImage(assets(id))));
}

export interface RenderOptions {
  /** Output pixels per content unit. */
  scale?: number;
  /** Alternatively: fit the longest edge into this many pixels. */
  maxSize?: number;
  /** Show a PDF background inverted (the editor's "Dark pages"). */
  invertBackground?: boolean;
}

export interface AreaOptions {
  /** Output size in pixels; the area is stretched to it (keep the ratio). */
  width: number;
  height: number;
  /** Draw paper colour, ruling and PDF background. Off: transparent. */
  paper?: boolean;
  /** Fill colour used when `paper` is off (JPEG/PDF have no transparency). */
  fill?: string;
  /** Only draw blocks with these ids (e.g. an exported selection). */
  only?: Set<string>;
  /** Show a PDF background inverted (the editor's "Dark pages"). */
  invertBackground?: boolean;
}

/**
 * Renders an arbitrary rectangle of a page. Ink is clipped to the sheet on a
 * fixed-size page, exactly like the editor shows it.
 */
export async function renderArea(
  page: Page,
  assets: Assets,
  area: ContentBounds,
  { width, height, paper = true, fill, only, invertBackground = false }: AreaOptions,
): Promise<HTMLCanvasElement | null> {
  await preload(page, assets);

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  if (!paper && fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const kx = canvas.width / area.width;
  const ky = canvas.height / area.height;
  ctx.scale(kx, ky);
  ctx.translate(-area.min.x, -area.min.y);

  // On a fixed or endless page there is no paper beyond the sheet's edge.
  const sheet = isEndless(page)
    ? boundsFromRect(0, 0, page.width, Math.max(area.max.y, endlessMinHeight(page.width)))
    : pageRect(page);
  const paperArea = sheet ? intersect(area, sheet) : area;
  const date = settingsStore.store.page_dates ? pageDateLabel(page) : undefined;
  const zoom = Math.min(kx, ky);
  if (paper && paperArea) {
    drawPaperBase(ctx, page, paperArea, date);
    if (!hasPdfLayer(page.layers)) drawPaperPdf(ctx, page, assets, invertBackground);
    if (!hasPatternLayer(page.layers)) drawPaperPattern(ctx, page, paperArea, zoom);
  }

  if (sheet) {
    ctx.beginPath();
    ctx.rect(sheet.min.x, sheet.min.y, sheet.width, sheet.height);
    ctx.clip();
  }

  const ink = (c: string) => adaptInk(c, page.background_color);
  const darkPaper = isDarkPaper(page.background_color);
  for (const l of page.layers) {
    if (!l.visible) continue;
    if (isPdfLayer(l)) {
      if (paper && paperArea) drawPaperPdf(ctx, page, assets, invertBackground);
      continue;
    }
    if (isPatternLayer(l)) {
      if (paper && paperArea) drawPaperPattern(ctx, page, paperArea, zoom);
      continue;
    }
    drawLayer(ctx, only ? l.blocks.filter((b) => only.has(b.id)) : l.blocks, assets, ink, darkPaper);
  }

  return canvas;
}

/**
 * Renders a whole page (paper, background and all visible layers) onto a new
 * canvas. Used for thumbnails, previews and export, so all of them match the
 * editor exactly.
 */
export async function renderPage(
  page: Page,
  assets: Assets,
  { scale, maxSize, invertBackground }: RenderOptions = {},
): Promise<HTMLCanvasElement | null> {
  let area = pageArea(page);
  if (!area) return null;

  // For thumbnails/previews (`maxSize`), keep very tall endless pages legible
  // by showing their top portion instead of shrinking width to a sliver.
  if (maxSize && isEndless(page) && area.height > area.width * 2) {
    area = boundsFromRect(area.min.x, area.min.y, area.width, area.width * 2);
  }

  const k = maxSize ? maxSize / Math.max(area.width, area.height) : (scale ?? 1);
  return renderArea(page, assets, area, {
    width: area.width * k,
    height: area.height * k,
    invertBackground,
  });
}

/** Longest edge of the preview stored in each file, in pixels. */
const PREVIEW_SIZE = 360;

/**
 * A PNG data URL of the note's first page, stored in the file so the explorer
 * can show it without opening the note. `null` for an empty infinite page.
 * Never throws: a missing preview must not stop a save.
 */
export async function notePreview(note: NoteData, assets: Assets): Promise<string | null> {
  try {
    const page = note.content.pages[0];
    const canvas = page && (await renderPage(page, assets, { maxSize: PREVIEW_SIZE }));
    return canvas ? await encodeCanvas(canvas) : null;
  } catch {
    return null;
  }
}

function intersect(a: ContentBounds, b: ContentBounds): ContentBounds | null {
  const x0 = Math.max(a.min.x, b.min.x);
  const y0 = Math.max(a.min.y, b.min.y);
  const x1 = Math.min(a.max.x, b.max.x);
  const y1 = Math.min(a.max.y, b.max.y);
  return x1 > x0 && y1 > y0 ? boundsFromRect(x0, y0, x1 - x0, y1 - y0) : null;
}
