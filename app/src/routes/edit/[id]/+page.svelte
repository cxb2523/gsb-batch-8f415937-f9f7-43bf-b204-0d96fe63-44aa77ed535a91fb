<script lang="ts">
  import { inputToPath, smoothedToPath } from "#lib/editor/svg.ts";
  import ToolCursor from "#lib/editor/ToolCursor.svelte";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
  import { tick, untrack } from "svelte";
  import LassoSelection from "#lib/editor/LassoSelection.svelte";
  import Ruler from "#lib/editor/Ruler.svelte";
  import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
  import { canvasController } from "#lib/editor/canvasController.svelte.ts";
  import LassoMenu from "#lib/editor/LassoMenu.svelte";
  import Toolbar from "#lib/editor/Toolbar.svelte";
  import ViewControls from "#lib/editor/ViewControls.svelte";
  import Paper from "#lib/editor/Paper.svelte";
  import ScrollPages from "#lib/editor/ScrollPages.svelte";
  import PageRail from "#lib/editor/PageRail.svelte";
  import TextEditorOverlay from "#lib/editor/TextEditorOverlay.svelte";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { insertImageFile } from "#lib/editor/import/image.ts";
  import { blockClipboard } from "#lib/state/blockClipboard.svelte.ts";
  import { goto } from "$app/navigation";
  import { laserManager } from "#lib/editor/state/laserManager.svelte.ts";
  import PdfImportDialog from "#lib/editor/import/PdfImportDialog.svelte";
  import { usePresenterSync } from "#lib/present/sync.svelte.ts";
  import { isPatternLayer, isPdfLayer } from "#lib/editor/layers.ts";
  import { resolve } from "$app/paths";

  let cursorX = $state(0);
  let cursorY = $state(0);
  let cursorVisible = $state(false);

  const view = $derived(canvasManager.viewBounds());

  /** CSS preview of a selection being moved or rotated/pinched (handle scaling
   *  is blitted on the selection canvas directly to avoid GPU compositor stretch). */
  const selectionTransform = $derived.by(() => {
    const g = lassoManager.gesture;
    if (g) {
      const f = canvasManager.translateToAbsolute(g.from);
      const t = canvasManager.translateToAbsolute(g.to);
      return `transform-origin: 0 0; transform: translate(${t.x}px, ${t.y}px) rotate(${g.angle}rad) scale(${g.scale}) translate(${-f.x}px, ${-f.y}px);`;
    }
    if (lassoManager.scaling) return "";
    const z = contentManager.zoom;
    return `transform: translate(${lassoManager.dragOffsetX * z}px, ${lassoManager.dragOffsetY * z}px);`;
  });
  const clip = $derived(canvasManager.sheet);

  // The stroke being drawn; a shape (an arrow, axes) may be several.
  const preview = $derived(
    canvasManager.shapes
      ? canvasManager.liveStrokes().map((s) => smoothedToPath(s, canvasManager.thickness))
      : [
          inputToPath(
            canvasManager.points,
            canvasManager.thickness,
            canvasManager.drawing,
            canvasManager.thinning,
          ),
        ],
  );

  // Without an open tab there is nothing to edit (e.g. after a reload).
  $effect(() => {
    if (!tabManager.tab) goto(resolve("/(dashboard)"));
  });

  // One effect for all canvas repaints: it tracks what is drawn and asks the
  // frame loop for a repaint whenever any of it changes.
  $effect(() => {
    canvasManager.watch();
  });

  // Live handle-scaling preview: blit the cached selection bitmap directly on
  // the selection canvas instead of CSS-scaling the full-viewport element.
  $effect(() => {
    void lassoManager.scaling;
    untrack(() => canvasManager.paintSelectionPreview());
  });

  // Fit the page into view when switching pages, and when opening a note
  // whose view was never moved (a new note).
  let shown: { note: string; page: number } | undefined;
  $effect(() => {
    // Closing the last tab swaps in a read-only placeholder note while this
    // page is still mounted; it has no view worth fitting.
    const tab = tabManager.tab;
    if (!tab) return;
    const note = contentManager.id;
    const page = contentManager.currentPage;
    void canvasManager.width;

    untrack(() => {
      if (canvasManager.width === 0) return;
      const pristine =
        contentManager.zoom === 1 &&
        contentManager.panX === 0 &&
        contentManager.panY === 0;
      // A switch made by scrolling (scroll mode) already kept the view in place.
      const scrolled = canvasManager.scrolledTo === page;
      canvasManager.scrolledTo = undefined;
      const changedPage = shown?.note === note && shown.page !== page && !scrolled;

      if (shown?.note !== note || changedPage) {
        if (changedPage || pristine)
          tick().then(() => {
            if (tabManager.tab === tab) canvasManager.fitPage();
          });
        else canvasManager.clampPan();
      }
      shown = { note, page };
    });
  });

  // Paste: an image from the system clipboard, else what was copied with
  // the lasso (blockClipboard).
  $effect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!tabManager.tab) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea")) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) =>
        f.type.startsWith("image/"),
      );
      if (file) {
        e.preventDefault();
        insertImageFile(file);
      } else if (blockClipboard.blocks.length) {
        e.preventDefault();
        blockClipboard.paste();
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  usePresenterSync();
</script>

<div
  class={[
    "w-full h-full relative touch-none overflow-hidden bg-base-3",
    {
      "hide-cursor":
        canvasManager.effectiveTool !== "text" &&
        !(canvasManager.effectiveTool === "lasso" && !lassoManager.isSelecting),
      "cursor-text": canvasManager.effectiveTool === "text",
    },
  ]}
  bind:clientWidth={canvasManager.width}
  bind:clientHeight={canvasManager.height}
  use:canvasController={{
    updateCursor: (visible, x, y) => {
      cursorVisible = visible;
      if (x !== undefined) cursorX = x;
      if (y !== undefined) cursorY = y;
    },
  }}
  role="document"
>
  <ScrollPages />
  <Paper part="base" />
  <!-- While a selection is up, ink and the PDF fade but the ruling does not,
       so each layer dims itself (Paper dims its PDF part). -->
  <div class="absolute w-full h-full top-0">
    {#each contentManager.layers as layer (`layer-${layer.id}`)}
      {#if isPdfLayer(layer)}
        {#if layer.visible}
          <Paper part="pdf" />
        {/if}
      {:else if isPatternLayer(layer)}
        {#if layer.visible}
          <Paper part="pattern" />
        {/if}
      {:else}
        <canvas
          class={["absolute top-0 transition-opacity", { "opacity-35": canvasManager.dimmed }]}
          style="width: {canvasManager.width}px; height: {canvasManager.height}px;"
          width={Math.round(canvasManager.width * canvasManager.dpr)}
          height={Math.round(canvasManager.height * canvasManager.dpr)}
          use:canvasManager.assignContext={layer.id}
        ></canvas>
      {/if}
    {/each}
  </div>
  <!-- The lasso selection; moving or scaling it only transforms this canvas. -->
  <canvas
    class="absolute top-0 pointer-events-none"
    style="width: {canvasManager.width}px; height: {canvasManager.height}px; {selectionTransform}"
    width={Math.round(canvasManager.width * canvasManager.dpr)}
    height={Math.round(canvasManager.height * canvasManager.dpr)}
    use:canvasManager.assignSelectionContext
  ></canvas>

  <svg
    class="w-full h-full absolute top-0 pointer-events-none"
    viewBox="{view.min.x} {view.min.y} {view.width} {view.height}"
    preserveAspectRatio="none"
  >
    {#if clip}
      <clipPath id="page-clip">
        <rect x={clip.min.x} y={clip.min.y} width={clip.width} height={clip.height} />
      </clipPath>
    {/if}
    {#each canvasManager.liveFills() as f, i (i)}
      <path
        d={f.d}
        fill={canvasManager.inkShown(f.color)}
        fill-opacity={f.opacity}
        clip-path={clip ? "url(#page-clip)" : undefined}
      />
    {/each}
    <g
      fill={canvasManager.inkShown(canvasManager.inkColor)}
      fill-opacity={canvasManager.opacity}
      clip-path={clip ? "url(#page-clip)" : undefined}
    >
      {#each preview as d, i (i)}
        <path {d} />
      {/each}
    </g>
    <Ruler />
    <LassoSelection />
    {#each laserManager.strokes as s (s.id)}
      <path
        d={laserManager.pathFor(s, 6 / contentManager.zoom)}
        class="fill-destructive"
        clip-path={clip ? "url(#page-clip)" : undefined}
        style="opacity: {s.opacity}; filter: drop-shadow(0 0 4px var(--destructive));"
      />
    {/each}
  </svg>
  <TextEditorOverlay />
  <ToolCursor visible={cursorVisible} x={cursorX} y={cursorY} />
  <LassoMenu />
</div>

<Toolbar />
<PdfImportDialog />
<ViewControls />
<PageRail />
