import type { Block, Page } from "#lib/tauri/bindings.ts";
import type { ImportedBlock, ImportedMedia, ImportedPage } from "#lib/plugins/importTypes.ts";
import { makeContentLayer, makePatternLayer, makePdfLayer } from "../layers";
import { shapePoints } from "../shapes";

/*
 * Turns what an importer returned (`plugins/importTypes.ts`) into pages
 * and blocks. Pure: attachments are stored before this runs, and `asset`
 * gives the id each one got.
 */

const HEX = /^#[0-9a-f]{6}$/i;
const finite = (...v: number[]) => v.every(Number.isFinite);
const color = (c: string, fallback = "#000000") => (HEX.test(c) ? c : fallback);

/** The block, or null for one that cannot be drawn (no points, a number that is not one). */
export function toBlock(b: ImportedBlock, asset: (m: ImportedMedia) => string): Block | null {
  const id = crypto.randomUUID();
  switch (b.type) {
    case "Stroke":
    case "Shape": {
      const points = b.type === "Stroke" ? b.points : shapePoints(b.shape);
      if (points.length === 0 || !points.every((p) => finite(p.x, p.y, p.pressure))) return null;
      if (!finite(b.thickness) || b.thickness <= 0) return null;
      const block: Block = {
        type: "Stroke",
        id,
        points,
        color: color(b.color),
        thickness: b.thickness,
        opacity: Math.min(1, Math.max(0.05, b.opacity ?? 1)),
      };
      // Shapes are sampled exactly; denoising would round their corners.
      if (b.type === "Shape" || b.smoothed) block.smoothed = true;
      if (b.type === "Stroke" && b.thinning) block.thinning = Math.min(1, Math.max(0, b.thinning));
      if (b.fill && HEX.test(b.fill)) {
        block.fill = b.fill;
        if (b.fill_opacity !== undefined) block.fill_opacity = Math.min(1, Math.max(0, b.fill_opacity));
      }
      return block;
    }
    case "Text":
      if (!b.text || !finite(b.x, b.y, b.width, b.font_size) || b.font_size <= 0) return null;
      return {
        type: "Text",
        id,
        x: b.x,
        y: b.y,
        width: b.width,
        text: b.text,
        font_size: b.font_size,
        color: color(b.color),
        ...(b.rotation && finite(b.rotation) ? { rotation: b.rotation } : {}),
      };
    case "Image":
      if (!finite(b.x, b.y, b.width, b.height) || b.width <= 0 || b.height <= 0) return null;
      return {
        type: "Image",
        id,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        asset: asset(b.media),
        ...(b.rotation && finite(b.rotation) ? { rotation: b.rotation } : {}),
      };
  }
}

/**
 * The page, made from the app's default page (`template`) with the
 * importer's size, background and blocks on one layer.
 */
export function toPage(
  p: ImportedPage,
  template: Page,
  asset: (m: ImportedMedia) => string,
  background?: { asset: string; text: string },
): Page {
  const content = makeContentLayer("Layer 1");
  content.blocks = p.blocks.map((b) => toBlock(b, asset)).filter((b) => b !== null);
  return {
    ...template,
    id: crypto.randomUUID(),
    name: p.name ?? "",
    width: Math.max(1, Math.round(p.width)),
    height: Math.max(1, Math.round(p.height)),
    // The importer's background stands in for the app's paper patterns.
    pattern: null,
    background_color: color(p.background_color ?? "", "#ffffff"),
    background_asset: background?.asset ?? null,
    background_text: background?.text || null,
    background_crop: null,
    regions: [],
    section: null,
    created_at: p.created_at ?? Date.now(),
    layers: background
      ? [makePdfLayer(), makePatternLayer(), content]
      : [makePatternLayer(), content],
  };
}
