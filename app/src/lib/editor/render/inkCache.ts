import type { Block } from "#lib/tauri/bindings.ts";
import { boundsFromRect, boundsIntersect, type ContentBounds } from "#lib/util/canvasBounds.ts";
import { drawBlocks, type Assets, type InkColor } from "./draw";

/*
 * A layer's ink as a bitmap, so panning moves a picture instead of drawing
 * every stroke again. Drawing thousands of outlined strokes is cheap for
 * the script but not for the GPU: on a page of 7000 strokes it took 65 ms
 * and more per frame, which is what made panning lag.
 *
 * The bitmap covers the view plus a margin, at the zoom it was drawn at.
 * Each frame the layer canvas only copies it at the current pan. It is
 * drawn again when the view leaves it, when the zoom settles at a new
 * value (until then the old one is shown scaled), or when what it shows
 * changes; a stroke added at the end of the layer and the eraser's area
 * are drawn into it in place.
 */

/** Extra room around the view, as a fraction of its size on each side. */
const MARGIN = 0.5;
/** The bitmap never has more pixels than this (about 64 MB). */
const MAX_PIXELS = 16_000_000;

/** Everything besides the blocks and the view that changes what the ink looks like. */
export interface InkLook {
  zoom: number;
  dpr: number;
  /** Ink is clipped to this (the sheet); null for an infinite page. */
  clip: ContentBounds | null;
  /** Blocks drawn elsewhere (the selection, the text being edited). */
  skip: ReadonlySet<string>;
  /** Changes whenever the same ids would draw differently (paper colour, a loaded image or font). */
  style: string;
  /** Whether the paper shown behind this ink is dark (selects screen vs multiply for highlighters). */
  darkPaper?: boolean;
}

export interface Placement {
  /** Screen position of content (0, 0), in CSS px, and the zoom. */
  originX: number;
  originY: number;
  zoom: number;
  dpr: number;
}

export class InkCache {
  // Made on first use: editor state is created when its module loads.
  #canvasEl: HTMLCanvasElement | undefined;
  #context: CanvasRenderingContext2D | undefined;
  get canvas(): HTMLCanvasElement {
    return (this.#canvasEl ??= document.createElement("canvas"));
  }
  // Rastered on the CPU: the GPU took 400-600 ms to fill a 7000-stroke
  // page, and stalled every frame meanwhile; the CPU takes 100-200 ms.
  // Copying the finished bitmap to the layer canvas stays as cheap.
  get #ctx(): CanvasRenderingContext2D {
    return (this.#context ??= this.canvas.getContext("2d", { willReadFrequently: true })!);
  }
  /** The content area the bitmap covers, and how it was drawn. */
  #region: ContentBounds | null = null;
  #look: InkLook | undefined;
  #blocks: Block[] = [];

  /**
   * Brings the bitmap up to date for `view` and copies it to `target`
   * (which it clears). `area` is the only part that changed since the last
   * call (the eraser), when known. Returns whether the bitmap was shown
   * scaled, i.e. a sharp redraw is due once the zoom settles.
   */
  paint(
    target: CanvasRenderingContext2D,
    blocks: Block[],
    look: InkLook,
    view: ContentBounds,
    at: Placement,
    assets: Assets,
    ink: InkColor,
    opts: { area?: ContentBounds; sharp: boolean; transform?: (ctx: CanvasRenderingContext2D) => void },
  ): boolean {
    const old = this.#look;
    const sameLook =
      !!old &&
      old.dpr === look.dpr &&
      old.skip === look.skip &&
      old.style === look.style &&
      sameBounds(old.clip, look.clip);
    const visible = look.clip ? intersect(view, look.clip) : view;
    const covered = !visible || (!!this.#region && contains(this.#region, visible));

    let scaled = false;
    if (sameLook && old!.zoom === look.zoom && covered) {
      // Same picture, maybe moved: patch in what changed.
      if (opts.area) this.#redrawArea(blocks, opts.area, assets, ink);
      else if (!sameIds(this.#blocks, blocks)) {
        if (startsWith(blocks, this.#blocks)) this.#drawOver(blocks.slice(this.#blocks.length), assets, ink);
        else this.#render(blocks, look, view, assets, ink);
      }
      this.#blocks = blocks;
    } else if (sameLook && old!.zoom !== look.zoom && !opts.sharp && !opts.area && sameIds(this.#blocks, blocks) && this.#region) {
      // Zooming: show the old picture scaled until the zoom settles.
      scaled = true;
    } else {
      this.#render(blocks, look, view, assets, ink);
    }

    this.blit(target, at, opts.transform);
    return scaled;
  }

  /** Draws everything anew for `view`, at `look`. */
  #render(blocks: Block[], look: InkLook, view: ContentBounds, assets: Assets, ink: InkColor) {
    this.#look = look;
    this.#blocks = blocks;
    const scale = look.zoom * look.dpr;
    let mx = view.width * MARGIN;
    let my = view.height * MARGIN;
    // Keep within the pixel budget: shrink the margin first.
    const px = (w: number, h: number) => w * scale * h * scale;
    while (mx + my > 1 && px(view.width + 2 * mx, view.height + 2 * my) > MAX_PIXELS) {
      mx /= 2;
      my /= 2;
    }
    let region: ContentBounds | null = boundsFromRect(
      view.min.x - mx,
      view.min.y - my,
      view.width + 2 * mx,
      view.height + 2 * my,
    );
    if (look.clip) region = intersect(region, look.clip);
    // Whole device pixels, so the picture lines up with the screen.
    if (region) {
      const x0 = Math.floor(region.min.x * scale) / scale;
      const y0 = Math.floor(region.min.y * scale) / scale;
      const x1 = Math.ceil(region.max.x * scale) / scale;
      const y1 = Math.ceil(region.max.y * scale) / scale;
      region = boundsFromRect(x0, y0, x1 - x0, y1 - y0);
    }
    this.#region = region;

    const w = region ? Math.max(1, Math.min(16384, Math.round(region.width * scale))) : 1;
    const h = region ? Math.max(1, Math.min(16384, Math.round(region.height * scale))) : 1;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    } else {
      this.#ctx.resetTransform();
      this.#ctx.clearRect(0, 0, w, h);
    }
    if (!region) return;
    this.#drawOver(blocks, assets, ink);
  }

  /** Draws `blocks` over the bitmap, within its region and the clip. */
  #drawOver(blocks: Block[], assets: Assets, ink: InkColor, area?: ContentBounds) {
    const region = this.#region;
    const look = this.#look;
    if (!region || !look || blocks.length === 0) return;
    const ctx = this.#ctx;
    ctx.save();
    this.#toContent();
    if (look.clip) {
      ctx.beginPath();
      ctx.rect(look.clip.min.x, look.clip.min.y, look.clip.width, look.clip.height);
      ctx.clip();
    }
    drawBlocks(ctx, blocks, assets, area ?? region, look.skip, ink, !!look.darkPaper);
    ctx.restore();
  }

  /** Clears `area` and draws it again (the eraser changed only that). */
  #redrawArea(blocks: Block[], area: ContentBounds, assets: Assets, ink: InkColor) {
    const region = this.#region;
    if (!region || !boundsIntersect(region, area)) return;
    const scale = this.#look!.zoom * this.#look!.dpr;
    // In whole pixels with a margin, so no anti-aliased edge is left behind.
    const x = Math.floor((area.min.x - region.min.x) * scale) - 2;
    const y = Math.floor((area.min.y - region.min.y) * scale) - 2;
    const w = Math.ceil((area.max.x - region.min.x) * scale) + 2 - x;
    const h = Math.ceil((area.max.y - region.min.y) * scale) + 2 - y;
    const ctx = this.#ctx;
    ctx.save();
    ctx.resetTransform();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.clearRect(x, y, w, h);
    this.#drawOver(blocks, assets, ink, area);
    ctx.restore();
  }

  #toContent() {
    const region = this.#region!;
    const s = this.#look!.zoom * this.#look!.dpr;
    this.#ctx.setTransform(s, 0, 0, s, -region.min.x * s, -region.min.y * s);
  }

  /** Whether the cached bitmap was drawn from the same blocks (by id). */
  matches(blocks: Block[]): boolean {
    return sameIds(this.#blocks, blocks);
  }

  /** Copies the bitmap onto the layer canvas at the current view, with an optional device-pixel transform. */
  blit(target: CanvasRenderingContext2D, at: Placement, transform?: (ctx: CanvasRenderingContext2D) => void) {
    target.resetTransform();
    target.clearRect(0, 0, target.canvas.width, target.canvas.height);
    const region = this.#region;
    const look = this.#look;
    if (!region || !look) return;
    target.save();
    if (transform) transform(target);
    const s = at.zoom * at.dpr;
    const x = (at.originX * at.dpr) + region.min.x * s;
    const y = (at.originY * at.dpr) + region.min.y * s;
    if (!transform && at.zoom === look.zoom && at.dpr === look.dpr) {
      // Unscaled: on whole pixels, so ink stays crisp while panning.
      target.drawImage(this.canvas, Math.round(x), Math.round(y));
    } else {
      target.imageSmoothingQuality = "medium";
      target.drawImage(this.canvas, x, y, region.width * s, region.height * s);
    }
    target.restore();
  }
}

function sameBounds(a: ContentBounds | null, b: ContentBounds | null) {
  if (!a || !b) return a === b;
  return a.min.x === b.min.x && a.min.y === b.min.y && a.max.x === b.max.x && a.max.y === b.max.y;
}

function contains(outer: ContentBounds, inner: ContentBounds) {
  return (
    inner.min.x >= outer.min.x && inner.min.y >= outer.min.y && inner.max.x <= outer.max.x && inner.max.y <= outer.max.y
  );
}

function intersect(a: ContentBounds, b: ContentBounds): ContentBounds | null {
  const x0 = Math.max(a.min.x, b.min.x);
  const y0 = Math.max(a.min.y, b.min.y);
  const x1 = Math.min(a.max.x, b.max.x);
  const y1 = Math.min(a.max.y, b.max.y);
  return x1 > x0 && y1 > y0 ? boundsFromRect(x0, y0, x1 - x0, y1 - y0) : null;
}

/*
 * Blocks are compared by id: an id never changes its content, and the same
 * block can come as different objects (the note's, or the eraser's copy).
 */
function sameIds(a: Block[], b: Block[]) {
  return a === b || (a.length === b.length && startsWith(b, a));
}

/** Whether `list` begins with the blocks of `prefix`. */
function startsWith(list: Block[], prefix: Block[]) {
  if (prefix.length > list.length) return false;
  for (let i = 0; i < prefix.length; i++) if (list[i].id !== prefix[i].id) return false;
  return true;
}
