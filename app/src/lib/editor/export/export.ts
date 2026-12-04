import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { commands, type NoteData, type Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { snapshotNote } from "../plain.svelte";
import { assetDataUrl, type Assets } from "../assets";
import { usedAssets } from "../blocks";
import { pageDateLabel } from "../pageDate";
import { pageArea, renderArea } from "../render/page";
import { areaToSvg } from "../render/svg";
import { buildVectorPdf, type VectorPdfPage } from "./pdfWriter";
import { buildVectorPdfPage } from "./vectorPdf";
import { base64ToBytes, bytesToBase64, embedInPng, embedInSvg } from "./embed";
import { nominalSize, regionBounds } from "./regions";
import { CSS_PX_PER_UNIT, UNITS_PER_INCH } from "../pageFormats";
import { isDarkPaper } from "../inkColor";

export type ExportMode = "pages" | "selection" | "regions";
export type ExportFormat = "pdf" | "png" | "jpg" | "svg";

/** What one output page/file is made of. */
export interface ExportJob {
  name: string;
  page: Page;
  /** The part of the page to render, in content units. */
  area: ContentBounds;
  /** Output size at 1x, in content units (`UNITS_PER_INCH`). */
  size: { width: number; height: number };
  /** Only these blocks (selection export). */
  only?: Set<string>;
}

/** For "pages": every page, the open one, or the pages with these ids. */
export type PageChoice = "all" | "current" | string[];

export interface ExportOptions {
  mode: ExportMode;
  pages: PageChoice;
  format: ExportFormat;
  /** Pixels per CSS pixel (96 per inch) for PNG/JPG. */
  scale: number;
  /** Include paper colour, ruling and PDF backgrounds. */
  paper: boolean;
  /** Embed editable `.rnpf` data of what was exported (PDF, PNG, SVG only). */
  embed?: boolean;
}

const UNITS_TO_PT = 72 / UNITS_PER_INCH;
const SELECTION_MARGIN = 16;

export const FORMAT_INFO: Record<ExportFormat, { label: string; filter: string; mime: string }> = {
  pdf: { label: "PDF", filter: "PDF document", mime: "application/pdf" },
  png: { label: "PNG", filter: "PNG image", mime: "image/png" },
  jpg: { label: "JPG", filter: "JPEG image", mime: "image/jpeg" },
  svg: { label: "SVG", filter: "SVG image", mime: "image/svg+xml" },
};

/** Turns the chosen mode into a list of things to render. */
export function planJobs(opts: Pick<ExportOptions, "mode" | "pages">): ExportJob[] {
  const pages = contentManager.pages;

  switch (opts.mode) {
    case "pages": {
      const choice = opts.pages;
      const indices =
        choice === "all"
          ? pages.map((_, i) => i)
          : choice === "current"
            ? [contentManager.currentPage]
            : pages.flatMap((p, i) => (choice.includes(p.id) ? [i] : []));
      return indices.flatMap((i) => {
        const area = pageArea(pages[i]);
        return area
          ? [{ name: pages[i].name, page: pages[i], area, size: { width: area.width, height: area.height } }]
          : [];
      });
    }
    case "selection": {
      const b = lassoManager.boundingBox;
      if (!lassoManager.selection || !b || b.width === 0) return [];
      const m = SELECTION_MARGIN;
      const area = boundsFromRect(b.x - m, b.y - m, b.width + 2 * m, b.height + 2 * m);
      return [
        {
          name: "Selection",
          page: contentManager.page,
          area,
          size: { width: area.width, height: area.height },
          only: new Set(lassoManager.selectedIds),
        },
      ];
    }
    case "regions":
      // Export order: page order, then each page's own region order.
      return pages.flatMap((page) =>
        page.regions.map((r) => ({
          name: r.name,
          page,
          area: regionBounds(r),
          size: nominalSize(r),
        })),
      );
  }
}

/*
 * Pages picked elsewhere (the page overview's selection, a section) for the
 * export page to start with. Handed over in memory: the export page takes
 * them once when it opens.
 */
let requestedPages: string[] | undefined;

/** Opens the export page with these pages picked. */
export function exportPages(ids: string[]) {
  requestedPages = ids;
}

/** The pages `exportPages` asked for, once. */
export function takeRequestedPages(): string[] | undefined {
  const ids = requestedPages;
  requestedPages = undefined;
  return ids;
}

function toBase64(bytes: Uint8Array) {
  return bytesToBase64(bytes);
}

/**
 * Builds a trimmed `NoteData` containing only the pages (and, for selection
 * exports, only the selected blocks) covered by `jobs`, then packs it into
 * `.rnpf` bytes via the backend.
 */
async function packEmbeddedRnpf(jobs: ExportJob[], includePaper: boolean): Promise<{ base64: string; bytes: Uint8Array } | null> {
  const tab = tabManager.tab;
  if (!tab || jobs.length === 0) return null;
  const full = snapshotNote(tab.note);
  const pageById = new Map(full.content.pages.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const exportedPages: Page[] = [];

  for (const job of jobs) {
    if (job.only) {
      const src = pageById.get(job.page.id) ?? job.page;
      const copy: Page = {
        ...src,
        layers: src.layers.map((l) => ({
          ...l,
          blocks: l.blocks.filter((b) => job.only!.has(b.id)),
        })),
      };
      if (!includePaper) {
        copy.background_asset = null;
        copy.background_crop = null;
      }
      exportedPages.push(copy);
    } else if (!seen.has(job.page.id)) {
      seen.add(job.page.id);
      exportedPages.push(pageById.get(job.page.id) ?? job.page);
    }
  }

  const trimmed: NoteData = {
    meta: { ...full.meta, id: crypto.randomUUID(), folder: null, tags: [] },
    content: { pages: exportedPages },
    state: {
      zoom: 1,
      pan_x: 0,
      pan_y: 0,
      current_page: 0,
      current_layer: 0,
      collapsed_sections: [],
      scroll: false,
    },
  };

  const b64 = await commands.packNoteBytes(tab.assets, trimmed);
  if (!b64) return null;
  return { base64: b64, bytes: base64ToBytes(b64) };
}

async function canvasBytes(canvas: HTMLCanvasElement, type: string, quality?: number) {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  if (!blob) throw new Error("Encoding failed");
  return new Uint8Array(await blob.arrayBuffer());
}

function baseName() {
  return contentManager.title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Note";
}

/**
 * The page's attachments as data URLs, so an SVG file stands on its own
 * (inside the app they are `rnasset:` URLs, meaningless anywhere else).
 */
async function embeddedAssets(page: Page): Promise<Assets> {
  const urls = contentManager.assets;
  const data = new Map<string, string>();
  await Promise.all(
    [...usedAssets([page])].map(async (id) => {
      const url = await assetDataUrl(urls(id));
      if (url) data.set(id, url);
    }),
  );
  return (id) => data.get(id);
}

/** Maximum pixel dimension for raster export so huge infinite pages don't fail canvas allocation. */
const MAX_RASTER_PX = 8192;

async function raster(job: ExportJob, o: ExportOptions, opaque: boolean) {
  let width = job.size.width * o.scale * CSS_PX_PER_UNIT;
  let height = job.size.height * o.scale * CSS_PX_PER_UNIT;
  const maxDim = Math.max(width, height);
  if (maxDim > MAX_RASTER_PX) {
    const k = MAX_RASTER_PX / maxDim;
    width *= k;
    height *= k;
  }
  return renderArea(job.page, contentManager.assets, job.area, {
    width,
    height,
    paper: o.paper,
    // JPEG and PDF have no transparency: without paper, use white.
    fill: opaque ? "#ffffff" : undefined,
  });
}

/**
 * Renders and saves. PDF is always one file (one page per job); images are
 * one file per job, written into a chosen folder when there are several.
 * Returns whether anything was written.
 */
export async function runExport(o: ExportOptions): Promise<boolean> {
  const jobs = planJobs(o);
  if (jobs.length === 0) {
    popupManager.add({ type: "warning", message: "There is nothing to export." });
    return false;
  }

  const ext = o.format;
  const info = FORMAT_INFO[ext];
  const base = baseName();

  if (ext === "pdf") {
    const pages: VectorPdfPage[] = [];
    for (const job of jobs) {
      const dateLabel = settingsStore.store.page_dates ? pageDateLabel(job.page) : undefined;
      pages.push(
        await buildVectorPdfPage(job.page, contentManager.assets, job.area, {
          paper: o.paper,
          only: job.only,
          dateLabel,
          widthPt: job.size.width * UNITS_TO_PT,
          heightPt: job.size.height * UNITS_TO_PT,
        }),
      );
    }
    const embedded = o.embed ? await packEmbeddedRnpf(jobs, o.paper) : null;
    const pdfBytes = buildVectorPdf(
      pages,
      embedded ? { name: `${base}.rnpf`, bytes: embedded.bytes } : undefined,
    );
    return done(await commands.exportFile(toBase64(pdfBytes), `${base}.pdf`, info.filter, ext));
  }

  const files: { name: string; data_base64: string }[] = [];
  for (const [i, job] of jobs.entries()) {
    let bytes: Uint8Array;
    if (ext === "svg") {
      const assets = await embeddedAssets(job.page);
      const dateLabel = settingsStore.store.page_dates ? pageDateLabel(job.page) : undefined;
      let svg = areaToSvg(job.page, assets, job.area, {
        paper: o.paper,
        only: job.only,
        // Sized in CSS pixels, so it has its real size when printed.
        size: { width: job.size.width * CSS_PX_PER_UNIT, height: job.size.height * CSS_PX_PER_UNIT },
        dateLabel,
      });
      if (o.embed) {
        const embedded = await packEmbeddedRnpf([job], o.paper);
        if (embedded) svg = embedInSvg(svg, embedded.base64);
      }
      bytes = new TextEncoder().encode(svg);
    } else {
      const canvas = await raster(job, o, ext === "jpg");
      if (!canvas) continue;
      bytes = await canvasBytes(canvas, info.mime, ext === "jpg" ? 0.92 : undefined);
      if (ext === "png" && o.embed) {
        const embedded = await packEmbeddedRnpf([job], o.paper);
        if (embedded) bytes = embedInPng(bytes, embedded.bytes);
      }
    }
    const suffix = jobs.length > 1 ? ` - ${String(i + 1).padStart(2, "0")} ${job.name}` : "";
    files.push({ name: `${base}${suffix}.${ext}`, data_base64: toBase64(bytes) });
  }

  if (files.length === 1)
    return done(await commands.exportFile(files[0].data_base64, files[0].name, info.filter, ext));
  return done(await commands.exportFiles(files), files.length);
}

/** Whether `copyExport` can copy these options: one image, not a PDF. */
export function canCopy(o: Pick<ExportOptions, "mode" | "pages" | "format">): boolean {
  return o.format !== "pdf" && planJobs(o).length === 1;
}

/**
 * Copies a single-image export to the clipboard instead of saving it: a
 * bitmap for PNG and JPG (always as PNG, which every app pastes), the
 * markup for SVG. Returns whether it was copied.
 */
export async function copyExport(o: ExportOptions): Promise<boolean> {
  const jobs = planJobs(o);
  if (jobs.length !== 1 || o.format === "pdf") {
    popupManager.add({ type: "warning", message: "Only a single image can be copied." });
    return false;
  }
  const job = jobs[0];
  let result;
  if (o.format === "svg") {
    const svg = areaToSvg(job.page, await embeddedAssets(job.page), job.area, {
      paper: o.paper,
      only: job.only,
      size: { width: job.size.width * CSS_PX_PER_UNIT, height: job.size.height * CSS_PX_PER_UNIT },
      dateLabel: settingsStore.store.page_dates ? pageDateLabel(job.page) : undefined,
    });
    result = await commands.copyText(svg);
  } else {
    const canvas = await raster(job, o, o.format === "jpg");
    if (!canvas) return false;
    result = await commands.copyImage(toBase64(await canvasBytes(canvas, "image/png")));
  }
  if (result.status === "error") {
    popupManager.add({ type: "destructive", message: result.error });
    return false;
  }
  popupManager.add({
    type: "success",
    message: o.format === "svg" ? "SVG code copied" : "Image copied",
  });
  return true;
}

/**
 * The lasso menu's "Copy as image": the selection as a PNG, on white (or
 * on its paper, for dark paper, whose ink is lightened to suit it), at
 * twice the size for sharp text when pasted.
 */
export function copySelectionImage() {
  const dark = isDarkPaper(contentManager.page.background_color);
  // "jpg" only makes the background opaque white; the clipboard gets a PNG.
  return copyExport({ mode: "selection", pages: "current", format: dark ? "png" : "jpg", scale: 2, paper: dark });
}

/** `path` is the (first) file written; several files are named by their folder. */
function done(path: string | null, count = 1) {
  if (path)
    popupManager.add({
      type: "success",
      message:
        count > 1
          ? `Exported ${count} files to ${path.replace(/[\\/][^\\/]*$/, "")}`
          : `Exported to ${path}`,
      action: {
        label: "Reveal in folder",
        onClick: async () => {
          try {
            await revealItemInDir(path);
          } catch (e) {
            popupManager.add({ type: "destructive", message: `Could not open the folder: ${e}` });
          }
        },
      },
    });
  return !!path;
}
