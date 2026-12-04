<script lang="ts">
  import PageThumbnail from "#lib/components/PageThumbnail.svelte";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
  import { pageDateLabel } from "./pageDate";
  import { canvasManager } from "./state/canvasManager.svelte";

  /*
   * A page rail along the side of the editor: one tick per page (longer at
   * a section's start, a dot for a bookmark, the current page highlighted).
   * Hovering or dragging along it previews the page under the pointer
   * (thumbnail, name, section, date); lifting or tapping opens it. Pages
   * switch on release only, so a fast drag past forty pages does not render
   * forty pages. Hidden for a single page.
   */

  const pages = $derived(contentManager.pages);
  const n = $derived(pages.length);
  const current = $derived(contentManager.currentPage);
  /** Opposite the toolbar when that is docked on the right. */
  const left = $derived(settingsStore.store.toolbar_dock === "right");

  let track = $state<HTMLElement>();
  /** The page previewed (hover or drag), and where along the track (0..1). */
  let preview = $state<{ i: number; at: number }>();
  let dragging = $state<number>();

  // Hide the rail while writing and for a brief cooldown afterwards so
  // strokes near the edge of the sheet cannot accidentally switch pages.
  const DRAW_COOLDOWN_MS = 1200;
  let suppressed = $state(false);
  $effect(() => {
    if (canvasManager.gesture) {
      suppressed = true;
      preview = undefined;
      return;
    }
    if (!suppressed) return;
    const timer = setTimeout(() => {
      suppressed = false;
    }, DRAW_COOLDOWN_MS);
    return () => clearTimeout(timer);
  });

  function pageAt(e: PointerEvent) {
    const r = track!.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return { i: Math.min(n - 1, Math.floor(at * n)), at };
  }

  function down(e: PointerEvent) {
    if (!track) return;
    e.preventDefault();
    track.setPointerCapture(e.pointerId);
    dragging = e.pointerId;
    preview = pageAt(e);
  }

  function move(e: PointerEvent) {
    if (!track) return;
    // A hovering mouse or pen previews too; a finger only while it drags.
    if (dragging === e.pointerId || (dragging === undefined && e.pointerType !== "touch")) preview = pageAt(e);
  }

  function up(e: PointerEvent) {
    if (dragging !== e.pointerId) return;
    dragging = undefined;
    const { i } = pageAt(e);
    if (i !== current) contentManager.currentPage = i;
    if (e.pointerType === "touch") preview = undefined;
  }

  const shown = $derived(preview && pages[preview.i]);
</script>

{#if n > 1}
  <div
    class={[
      "absolute top-20 z-20 w-8 flex justify-center group transition-opacity duration-200",
      left ? "left-1" : "right-1",
      suppressed && dragging === undefined && "opacity-0 pointer-events-none",
    ]}
    style:bottom="{canvasManager.bottomInset + 8}px"
    role="slider"
    aria-label="Pages"
    aria-orientation="vertical"
    aria-valuemin={1}
    aria-valuemax={n}
    aria-valuenow={current + 1}
    aria-valuetext="Page {current + 1} of {n}{pages[current]?.name ? `: ${pages[current].name}` : ''}"
    tabindex="-1"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onpointerleave={() => {
      if (dragging === undefined) preview = undefined;
    }}
  >
    <!-- The visible track; the wrapper around it is the wider touch target. -->
    <div
      bind:this={track}
      class={[
        "relative h-full rounded-full bg-base-1/70 backdrop-blur-md border border-content-1/10 shadow transition-all",
        dragging !== undefined ? "w-5" : "w-2.5 group-hover:w-5",
      ]}
    >
      {#each pages as p, i (p.id)}
        {@const startsSection = !!p.section && pages[i - 1]?.section?.id !== p.section.id}
        <span
          class={[
            "absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none",
            i === current ? "w-full h-1.5 bg-primary" : startsSection ? "w-3/4 h-0.5 bg-content-2" : "w-1/3 h-px bg-content-3",
          ]}
          style="top: {((i + 0.5) / n) * 100}%"
        ></span>
        {#if p.bookmarked}
          <span
            class="absolute -left-1.5 w-1.5 h-1.5 -translate-y-1/2 rounded-full bg-warning pointer-events-none"
            style="top: {((i + 0.5) / n) * 100}%"
          ></span>
        {/if}
      {/each}
    </div>

    {#if preview && shown}
      <!-- The page under the pointer, beside the rail. -->
      <div
        class={[
          "absolute w-44 p-2 rounded-xl bg-base-1/90 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-none flex flex-col gap-1.5 -translate-y-1/2",
          left ? "left-full ml-2" : "right-full mr-2",
        ]}
        style="top: clamp(5rem, {preview.at * 100}%, calc(100% - 5rem))"
      >
        <div class="w-full aspect-square rounded-md bg-base-3 grid place-items-center overflow-hidden p-1">
          <PageThumbnail page={shown} />
        </div>
        <div class="flex flex-col text-sm leading-tight">
          <span class="font-semibold truncate">
            <span class="tabular-nums text-content-3">{preview.i + 1}</span>
            {shown.name}
          </span>
          {#if shown.section}<span class="text-xs text-content-2 truncate">{shown.section.name}</span>{/if}
          {#if shown.created_at}<span class="text-xs text-content-3 truncate">{pageDateLabel(shown)}</span>{/if}
        </div>
      </div>
    {/if}
  </div>
{/if}
