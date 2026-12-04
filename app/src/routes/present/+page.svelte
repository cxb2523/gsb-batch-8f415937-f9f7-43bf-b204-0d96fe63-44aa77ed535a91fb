<script lang="ts">
  import { emit } from "@tauri-apps/api/event";
  import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import { endlessBounds, isEndless, pageRect } from "#lib/editor/pageFormats.ts";
  import { pageDateLabel } from "#lib/editor/pageDate.ts";
  import { hasPatternLayer, hasPdfLayer, isPatternLayer, isPdfLayer } from "#lib/editor/layers.ts";
  import { drawLayer, drawPaperBase, drawPaperPattern, drawPaperPdf } from "#lib/editor/render/draw.ts";
  import { adaptInk, isDarkPaper } from "#lib/editor/inkColor.ts";
  import { loadImage } from "#lib/editor/render/images.ts";
  import { sessionAssets, type Assets } from "#lib/editor/assets.ts";
  import { usedAssets } from "#lib/editor/blocks.ts";
  import { pageArea } from "#lib/editor/render/page.ts";
  import { inputToPath, smoothedToPath } from "#lib/editor/svg.ts";
  import {
    PRESENT_EVENT,
    READY_EVENT,
    type LaserStroke,
    type PresentMessage,
    type ViewMode,
  } from "#lib/present/protocol.ts";
  import type { Page, Point } from "#lib/tauri/bindings.ts";
  import { boundsFromRect, type ContentBounds } from "#lib/util/canvasBounds.ts";

  /*
   * The audience view: only the page, drawn with the same renderer as the
   * editor, no UI and no cursor. It keeps no note of its own; everything comes
   * from the editor as messages (see present/protocol.ts). Escape closes it.
   */

  const MARGIN = 32;
  const LASER_WIDTH = 6; // screen pixels

  let canvas = $state<HTMLCanvasElement>();
  let page: Page | undefined;
  let assets: Assets = () => undefined;
  let view = { zoom: 1, panX: 0, panY: 0, width: 1, height: 1 };
  let ink:
    | { strokes: Point[][]; color: string; thickness: number; opacity: number; thinning: number; shape: boolean }
    | undefined;
  let laser: LaserStroke[] = [];
  let mode: ViewMode = "fit";
  let blank = $state(false);
  let pageDates = false;
  let spotlight = false;

  let frame = 0;
  function redraw() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  /** The content area to show: the page (fit) or what the presenter sees (follow). */
  function shownArea(p: Page): ContentBounds | null {
    if (mode === "follow") {
      const w = view.width / view.zoom;
      const h = view.height / view.zoom;
      return boundsFromRect(-view.panX - w / 2, -view.panY - h / 2, w, h);
    }
    return pageArea(p);
  }

  function paint() {
    frame = 0;
    const c = canvas;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;

    const dpr = window.devicePixelRatio;
    const W = c.clientWidth;
    const H = c.clientHeight;
    if (c.width !== Math.round(W * dpr)) c.width = Math.round(W * dpr);
    if (c.height !== Math.round(H * dpr)) c.height = Math.round(H * dpr);

    ctx.resetTransform();
    ctx.fillStyle = getComputedStyle(c).getPropertyValue("--base-3") || "#11111b";
    ctx.fillRect(0, 0, c.width, c.height);
    if (blank || !page) {
      ctx.fillStyle = "#000000";
      if (blank) ctx.fillRect(0, 0, c.width, c.height);
      return;
    }

    const area = shownArea(page) ?? boundsFromRect(-400, -300, 800, 600);
    const margin = mode === "fit" ? MARGIN : 0;
    const k = Math.min((W - 2 * margin) / area.width, (H - 2 * margin) / area.height);
    ctx.scale(dpr, dpr);
    ctx.translate(W / 2, H / 2);
    ctx.scale(k, k);
    ctx.translate(-(area.min.x + area.width / 2), -(area.min.y + area.height / 2));

    // Paper only on the sheet (or everywhere on a 2D infinite canvas).
    const cx = area.min.x + area.width / 2;
    const cy = area.min.y + area.height / 2;
    const visible = boundsFromRect(cx - W / k / 2, cy - H / k / 2, W / k, H / k);
    const sheet = isEndless(page)
      ? boundsFromRect(0, 0, page.width, Math.max(visible.max.y, endlessBounds(page, 24).max.y))
      : pageRect(page);
    const dateLabel = pageDates ? pageDateLabel(page) : undefined;
    const paperArea = sheet ?? visible;
    drawPaperBase(ctx, page, paperArea, dateLabel);
    if (!hasPdfLayer(page.layers)) drawPaperPdf(ctx, page, assets);
    if (!hasPatternLayer(page.layers)) drawPaperPattern(ctx, page, paperArea, k);

    ctx.save();
    if (sheet) {
      ctx.beginPath();
      ctx.rect(sheet.min.x, sheet.min.y, sheet.width, sheet.height);
      ctx.clip();
    }
    const paper = page.background_color;
    const adapt = (c: string) => adaptInk(c, paper);
    const darkPaper = isDarkPaper(paper);
    for (const l of page.layers) {
      if (!l.visible) continue;
      if (isPdfLayer(l)) drawPaperPdf(ctx, page, assets);
      else if (isPatternLayer(l)) drawPaperPattern(ctx, page, paperArea, k);
      else drawLayer(ctx, l.blocks, assets, adapt, darkPaper);
    }

    // Not blended while drawn, as in the editor: committed, it blends only
    // within its layer.
    if (ink) {
      ctx.globalAlpha = ink.opacity;
      ctx.fillStyle = adapt(ink.color);
      for (const points of ink.strokes)
        if (points.length)
          ctx.fill(
            new Path2D(
              ink.shape
                ? smoothedToPath(points, ink.thickness)
                : inputToPath(points, ink.thickness, true, ink.thinning),
            ),
          );
      ctx.globalAlpha = 1;
    }

    // Page-only laser trails (clipped to the sheet when fixed/endless).
    const red = getComputedStyle(c).getPropertyValue("--destructive") || "#f38ba8";
    for (const s of laser) {
      ctx.globalAlpha = s.opacity;
      ctx.shadowColor = red;
      ctx.shadowBlur = 12;
      ctx.fillStyle = red;
      ctx.fill(new Path2D(inputToPath(s.points, LASER_WIDTH / k, false)));
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.restore();

    // Spotlight: dim the audience view except a soft circle around the laser tip.
    if (spotlight && laser.length > 0) {
      const latest = laser[laser.length - 1];
      const tip = latest.points[latest.points.length - 1];
      if (tip) {
        const sx = ((tip.x - (area.min.x + area.width / 2)) * k + W / 2) * dpr;
        const sy = ((tip.y - (area.min.y + area.height / 2)) * k + H / 2) * dpr;
        const r = 140 * dpr;
        ctx.save();
        ctx.resetTransform();
        const grad = ctx.createRadialGradient(sx, sy, r * 0.65, sx, sy, r);
        grad.addColorStop(0, "rgba(0, 0, 0, 0)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0.65)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.restore();
      }
    }
  }

  function receive(msg: PresentMessage) {
    switch (msg.kind) {
      case "page": {
        if (page?.id !== msg.page.id) laser = [];
        page = msg.page;
        const urls = (assets = sessionAssets(msg.assets));
        // The editor's scheduler doesn't run here, so repaint once the
        // page's images are decoded.
        const ids = [...usedAssets([msg.page])];
        if (ids.length) Promise.all(ids.map((id) => loadImage(urls(id)))).then(redraw);
        break;
      }
      case "view":
        view = msg;
        break;
      case "ink":
        ink = msg;
        break;
      case "laser":
        laser = msg.strokes;
        break;
      case "state":
        mode = msg.mode;
        blank = msg.blank;
        pageDates = msg.pageDates;
        spotlight = msg.spotlight;
        break;
    }
    redraw();
  }

  onMount(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      unlisten = await getCurrentWebviewWindow().listen<PresentMessage>(PRESENT_EVENT, (e) => receive(e.payload));
      // Ask whichever editor window is presenting for everything now that we can hear it.
      await emit(READY_EVENT);
    })();

    const resize = new ResizeObserver(redraw);
    if (canvas) resize.observe(canvas);

    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") getCurrentWindow().close();
    };
    window.addEventListener("keydown", key);

    return () => {
      unlisten?.();
      resize.disconnect();
      window.removeEventListener("keydown", key);
    };
  });
</script>

<svelte:head><title>RedNotes Plus — Audience</title></svelte:head>

<div class={["fixed inset-0 cursor-none", blank ? "bg-black" : "bg-base-3"]}>
  <canvas bind:this={canvas} class="w-full h-full block"></canvas>
</div>
