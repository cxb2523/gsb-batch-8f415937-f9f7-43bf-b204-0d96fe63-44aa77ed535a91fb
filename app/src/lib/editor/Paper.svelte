<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { PAGE_DATE, pageDateLabel } from "./pageDate";
  import { dotCopies, lineCopies, paperGuides, paperLabels, paperTile } from "./paper";
  import { uncroppedRect } from "./crop";
  import { hasPatternLayer, hasPdfLayer } from "./layers";
  import { settingsStore } from "#lib/state/settingsStore.svelte.ts";

  /*
   * The sheet under (and between) the ink: paper colour, imported PDF page,
   * and ruling. Drawn as SVG in content coordinates (the viewBox follows
   * pan/zoom), so the ruling stays locked to the page while the browser does
   * the tiling.
   *
   * `part`:
   * - "base"    paper colour, shadow and page date (always at the bottom; also
   *             draws PDF/pattern as a fallback if a page has no special layer
   *             entries for them).
   * - "pdf"     imported PDF page background (respecting `background_crop`),
   *             mounted at the PDF layer's z-position.
   * - "pattern" ruling, guides and labels, mounted at the Background layer's
   *             z-position so it can sit above attachments or PDFs.
   */
  let { part = "base" }: { part?: "base" | "pdf" | "pattern" } = $props();

  const uid = $props.id();
  const page = $derived(contentManager.page);
  /** Paper colours as shown: "Dark pages" shows light paper dark. */
  const shown = $derived(canvasManager.paperShown);
  const dateLabel = $derived(settingsStore.store.page_dates ? pageDateLabel(page) : undefined);
  const rect = $derived(canvasManager.sheet);
  const view = $derived(canvasManager.viewBounds());
  const area = $derived(rect ?? view);
  const zoom = $derived(contentManager.zoom);
  const tile = $derived(paperTile(page.pattern, page.pattern_scale));
  /** One screen pixel, in content units. */
  const px = $derived(1 / zoom);
  const background = $derived(
    page.background_asset && page.width > 0 && page.height > 0
      ? contentManager.assets(page.background_asset)
      : undefined,
  );
  const pdfRect = $derived(
    rect && background
      ? uncroppedRect(
          { x: rect.min.x, y: rect.min.y, width: rect.width, height: rect.height },
          page.background_crop,
        )
      : undefined,
  );
  const screen = $derived(
    rect
      ? {
          ...canvasManager.translateToAbsolute(rect.min),
          w: rect.width * zoom,
          h: rect.height * zoom,
        }
      : undefined,
  );

  const showBase = $derived(part === "base");
  const showPdf = $derived(
    part === "pdf" || (part === "base" && !hasPdfLayer(page.layers)),
  );
  const showPattern = $derived(
    part === "pattern" || (part === "base" && !hasPatternLayer(page.layers)),
  );
  const hasSvg = $derived(
    (showBase && !!dateLabel && !!rect) ||
      (showPdf && !!background && !!rect) ||
      (showPattern && (!!tile || paperGuides(page, rect?.height).length > 0 || paperLabels(page).length > 0)),
  );
</script>

{#if showBase}
  {#if screen}
    <!-- Paper colour and shadow; a div is far cheaper to shadow than SVG. -->
    <div
      class="absolute pointer-events-none shadow-[0_2px_16px_rgba(0,0,0,0.45)]"
      style="left: {screen.x}px; top: {screen.y}px; width: {screen.w}px; height: {screen.h}px; background-color: {shown.background};"
    ></div>
  {:else}
    <div
      class="absolute inset-0 pointer-events-none"
      style="background-color: {shown.background};"
    ></div>
  {/if}
{/if}

{#if hasSvg}
  <svg
    class="absolute inset-0 w-full h-full pointer-events-none"
    viewBox="{view.min.x} {view.min.y} {view.width} {view.height}"
    preserveAspectRatio="none"
  >
    <defs>
      {#if showPattern && tile}
        <pattern id="paper-{uid}" patternUnits="userSpaceOnUse" width={tile.width} height={tile.height}>
          {#each tile.rules as y, i (i)}
            <rect x="0" {y} width={tile.width} height={px} fill={shown.pattern} />
          {/each}
          {#each tile.columns as x, i (i)}
            <rect {x} y="0" width={px} height={tile.height} fill={shown.pattern} />
          {/each}
          {#each lineCopies(tile) as [x1, y1, x2, y2], i (i)}
            <line {x1} {y1} {x2} {y2} stroke={shown.pattern} stroke-width={px} />
          {/each}
          {#each dotCopies(tile) as [cx, cy], i (i)}
            <circle {cx} {cy} r={1.5} fill={shown.pattern} />
          {/each}
        </pattern>
      {/if}
      {#if showPdf && rect && page.background_crop}
        <clipPath id="pdf-crop-{uid}">
          <rect x={rect.min.x} y={rect.min.y} width={rect.width} height={rect.height} />
        </clipPath>
      {/if}
    </defs>

    {#if showPdf && background && rect && pdfRect}
      <image
        href={background}
        x={pdfRect.x}
        y={pdfRect.y}
        width={pdfRect.width}
        height={pdfRect.height}
        preserveAspectRatio="none"
        clip-path={page.background_crop ? `url(#pdf-crop-${uid})` : undefined}
        class="transition-opacity"
        opacity={canvasManager.dimmed ? 0.35 : 1}
        style={shown.inverted ? "filter: invert(0.86) hue-rotate(180deg)" : undefined}
      />
    {/if}
    {#if showPattern}
      {#if tile}
        <rect
          x={area.min.x}
          y={area.min.y}
          width={area.width}
          height={area.height}
          fill="url(#paper-{uid})"
        />
      {/if}
      {#each paperGuides(page, rect?.height) as g, i (i)}
        <line
          x1={g.x1}
          y1={g.y1}
          x2={g.x2}
          y2={g.y2}
          stroke={g.color ?? shown.pattern}
          stroke-width={g.weight * px}
        />
      {/each}
      {#each paperLabels(page) as l, i (i)}
        <text
          x={l.x}
          y={l.y}
          font-size={l.size}
          font-weight={l.bold ? 600 : 400}
          font-family="sans-serif"
          fill={l.color ?? shown.pattern}
        >
          {l.text}
        </text>
      {/each}
    {/if}
    {#if showBase && dateLabel && rect}
      <text
        x={rect.max.x - PAGE_DATE.right}
        y={rect.min.y + PAGE_DATE.top}
        text-anchor="end"
        font-size={PAGE_DATE.size}
        font-family="sans-serif"
        fill={PAGE_DATE.color}
      >
        {dateLabel}
      </text>
    {/if}
  </svg>
{/if}
