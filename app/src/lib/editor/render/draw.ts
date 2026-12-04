import type { Block, Page } from "#lib/tauri/bindings.ts";
import type { ContentBounds } from "#lib/util/canvasBounds.ts";
import { assertNever, blockVisibleIn } from "../blocks";
import { layoutText, textFont, TEXT_LINE_HEIGHT } from "../text";
import { getImage } from "./images";
import { PAGE_DATE } from "../pageDate";
import { lineBand, paperGuides, paperLabels, paperTile } from "../paper";
import { fillPath, strokePath } from "./strokes";
import { strokeFill } from "../fills";

/*
 * Pure drawing functions. The caller sets up the context transform so that
 * one unit is one content-space unit; these never touch editor state. The
 * live editor, page thumbnails and export all draw through here, so what you
 * see is what you export.
 */

export type { Assets } from "../assets";
import type { Assets } from "../assets";

/** The colour to draw an ink colour in (adapted to dark paper, see inkColor.ts). */
export type InkColor = (color: string) => string;
const asIs: InkColor = (c) => c;

export function drawBlock(
  ctx: CanvasRenderingContext2D,
  b: Block,
  assets: Assets,
  ink: InkColor = asIs,
  darkPaper = false,
  uncached = false,
) {
  switch (b.type) {
    case "Stroke": {
      // A filled shape: the area first, the outline over it.
      const fill = strokeFill(b);
      if (fill) {
        ctx.globalAlpha = fill.opacity;
        ctx.fillStyle = ink(fill.color);
        ctx.fill(fillPath(b, !uncached), "nonzero");
      }
      const highlight = b.opacity < 1;
      if (highlight) ctx.globalCompositeOperation = darkPaper ? "screen" : "multiply";
      ctx.globalAlpha = b.opacity;
      ctx.fillStyle = ink(b.color);
      ctx.fill(strokePath(b, !uncached));
      ctx.globalAlpha = 1;
      if (highlight) ctx.globalCompositeOperation = "source-over";
      return;
    }
    case "Text": {
      const { lines, height } = layoutText(b.text, b.width, b.font_size);
      if (b.rotation) {
        const cx = b.x + b.width / 2;
        const cy = b.y + height / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(b.rotation);
        ctx.translate(-cx, -cy);
      }
      ctx.font = textFont(b.font_size);
      ctx.fillStyle = ink(b.color);
      ctx.textBaseline = "top";
      const lh = b.font_size * TEXT_LINE_HEIGHT;
      // Centre the glyphs vertically in each line box, like CSS does.
      const lead = (lh - b.font_size) / 2;
      lines.forEach((line, i) => ctx.fillText(line, b.x, b.y + lead + i * lh));
      if (b.rotation) ctx.restore();
      return;
    }
    case "Image": {
      const img = getImage(assets(b.asset));
      if (img) {
        const transformed = !!(b.rotation || b.flip_x || b.flip_y);
        if (transformed) {
          const cx = b.x + b.width / 2;
          const cy = b.y + b.height / 2;
          ctx.save();
          ctx.translate(cx, cy);
          if (b.rotation) ctx.rotate(b.rotation);
          if (b.flip_x || b.flip_y) ctx.scale(b.flip_x ? -1 : 1, b.flip_y ? -1 : 1);
          ctx.translate(-cx, -cy);
        }
        if (b.crop) {
          const nw = img.naturalWidth || img.width;
          const nh = img.naturalHeight || img.height;
          ctx.drawImage(
            img,
            b.crop.x * nw,
            b.crop.y * nh,
            b.crop.width * nw,
            b.crop.height * nh,
            b.x,
            b.y,
            b.width,
            b.height,
          );
        } else {
          ctx.drawImage(img, b.x, b.y, b.width, b.height);
        }
        if (transformed) ctx.restore();
      }
      return;
    }
    default:
      assertNever(b);
  }
}

/**
 * Draws blocks, skipping any outside `view` (viewport culling) and any whose
 * id is in `skip` (e.g. the lasso selection, which is drawn as an overlay).
 */
export function drawBlocks(
  ctx: CanvasRenderingContext2D,
  blocks: Block[],
  assets: Assets,
  view?: ContentBounds,
  skip?: ReadonlySet<string>,
  ink?: InkColor,
  darkPaper = false,
) {
  for (const b of blocks) {
    if (skip?.has(b.id)) continue;
    if (view && !blockVisibleIn(b, view)) continue;
    drawBlock(ctx, b, assets, ink, darkPaper);
  }
}

/** A highlighter stroke: drawn with a multiply (screen on dark paper) blend. */
export const isHighlight = (b: Block) => b.type === "Stroke" && b.opacity < 1;

let scratch: HTMLCanvasElement | undefined;

/**
 * Draws one layer's blocks the way the editor shows them. There every layer
 * is a canvas of its own, so a highlighter blends only with ink of its own
 * layer, never with the paper, a PDF page or other layers. On one shared
 * canvas (export, thumbnails, presenter) a layer with highlighters is
 * therefore drawn apart first and then copied on.
 */
export function drawLayer(
  ctx: CanvasRenderingContext2D,
  blocks: Block[],
  assets: Assets,
  ink?: InkColor,
  darkPaper = false,
) {
  if (!blocks.some(isHighlight)) return drawBlocks(ctx, blocks, assets, undefined, undefined, ink, darkPaper);

  const { width, height } = ctx.canvas;
  scratch ??= document.createElement("canvas");
  if (scratch.width !== width) scratch.width = width;
  if (scratch.height !== height) scratch.height = height;
  const s = scratch.getContext("2d")!;
  s.resetTransform();
  s.clearRect(0, 0, width, height);
  s.setTransform(ctx.getTransform());
  drawBlocks(s, blocks, assets, undefined, undefined, ink, darkPaper);

  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();
  // Large exports would otherwise keep a second canvas of their size alive.
  if (width * height > 4096 * 4096) scratch = undefined;
}

/** Fills the solid paper colour and optional page date inside `area`. */
export function drawPaperBase(
  ctx: CanvasRenderingContext2D,
  page: Page,
  area: ContentBounds,
  dateLabel?: string,
) {
  ctx.fillStyle = page.background_color;
  ctx.fillRect(area.min.x, area.min.y, area.width, area.height);

  if (dateLabel && page.width > 0) {
    ctx.save();
    ctx.fillStyle = PAGE_DATE.color;
    ctx.font = `${PAGE_DATE.size}px sans-serif`;
    ctx.textAlign = "right";
    ctx.fillText(dateLabel, page.width - PAGE_DATE.right, PAGE_DATE.top);
    ctx.restore();
  }
}

/** Draws the page's imported PDF background, respecting `background_crop`. */
export function drawPaperPdf(
  ctx: CanvasRenderingContext2D,
  page: Page,
  assets: Assets,
  invertBackground = false,
) {
  if (!(page.background_asset && page.width > 0 && page.height > 0)) return;
  const img = getImage(assets(page.background_asset));
  if (!img) return;
  if (invertBackground) ctx.filter = "invert(0.86) hue-rotate(180deg)";
  if (page.background_crop) {
    const c = page.background_crop;
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    ctx.drawImage(
      img,
      c.x * nw,
      c.y * nh,
      c.width * nw,
      c.height * nh,
      0,
      0,
      page.width,
      page.height,
    );
  } else {
    ctx.drawImage(img, 0, 0, page.width, page.height);
  }
  ctx.filter = "none";
}

/** Draws the page's ruling pattern, guides and template labels inside `area`. */
export function drawPaperPattern(
  ctx: CanvasRenderingContext2D,
  page: Page,
  area: ContentBounds,
  zoom = 1,
) {
  const tile = paperTile(page.pattern, page.pattern_scale);
  const guides = paperGuides(page, area.max.y);
  const labels = paperLabels(page);
  if (!tile && guides.length === 0 && labels.length === 0) return;

  const line = 1 / zoom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(area.min.x, area.min.y, area.width, area.height);
  ctx.clip();
  ctx.fillStyle = page.pattern_color;
  ctx.strokeStyle = page.pattern_color;
  ctx.lineWidth = line;

  if (tile) {
    const tx0 = Math.floor(area.min.x / tile.width) * tile.width;
    const ty0 = Math.floor(area.min.y / tile.height) * tile.height;

    for (let ty = ty0; ty <= area.max.y; ty += tile.height) {
      for (const r of tile.rules) ctx.fillRect(area.min.x, ty + r, area.width, line);
      if (tile.lines.length) {
        // Each tile draws its band of the lines, so none is drawn twice.
        ctx.beginPath();
        for (let tx = tx0 - tile.width; tx <= area.max.x + tile.width; tx += tile.width)
          for (const l of tile.lines) {
            const [x1, y1, x2, y2] = lineBand(l, 0, tile.height);
            ctx.moveTo(tx + x1, ty + y1);
            ctx.lineTo(tx + x2, ty + y2);
          }
        ctx.stroke();
      }
      if (tile.dots.length) {
        const r = 1.5;
        ctx.beginPath();
        for (let tx = tx0; tx <= area.max.x; tx += tile.width)
          for (const [dx, dy] of tile.dots) {
            ctx.moveTo(tx + dx + r, ty + dy);
            ctx.arc(tx + dx, ty + dy, r, 0, Math.PI * 2);
          }
        ctx.fill();
      }
    }
    for (const c of tile.columns)
      for (let tx = tx0; tx <= area.max.x; tx += tile.width) ctx.fillRect(tx + c, area.min.y, line, area.height);
  }

  // Guides (Cornell, margin, weekly planner), stronger than the ruling.
  for (const g of guides) {
    ctx.lineWidth = g.weight * line;
    ctx.strokeStyle = g.color ?? page.pattern_color;
    ctx.beginPath();
    ctx.moveTo(g.x1, g.y1);
    ctx.lineTo(g.x2, g.y2);
    ctx.stroke();
  }
  for (const l of labels) {
    ctx.fillStyle = l.color ?? page.pattern_color;
    ctx.font = `${l.bold ? "600 " : ""}${l.size}px sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(l.text, l.x, l.y);
  }
  ctx.restore();
}

/**
 * Fills the paper colour, background image and ruling inside `area`, and
 * the page's date in its top margin if `dateLabel` is given (see pageDate.ts).
 */
export function drawPaper(
  ctx: CanvasRenderingContext2D,
  page: Page,
  area: ContentBounds,
  assets: Assets,
  zoom = 1,
  dateLabel?: string,
  /** Show a PDF background inverted, as "Dark pages" does on screen. */
  invertBackground = false,
) {
  drawPaperBase(ctx, page, area, dateLabel);
  drawPaperPdf(ctx, page, assets, invertBackground);
  drawPaperPattern(ctx, page, area, zoom);
}
