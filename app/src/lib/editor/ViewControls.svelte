<script lang="ts">
  import {
    IconChevronLeft,
    IconChevronRight,
    IconFocus2,
    IconMinus,
    IconPlus,
    IconLayoutGrid,
    IconSettings,
    IconMoon,
    IconSun,
    IconStar,
    IconStarFilled,
    IconLayoutRows,
    IconNote,
    IconCheck,
  } from "@tabler/icons-svelte";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { isFreeInfinite } from "./pageFormats";
  import PresenterBar from "#lib/present/PresenterBar.svelte";

  const btn =
    "w-11 h-11 grid place-items-center rounded-xl text-content-2 transition-all hover:bg-overlay/30 hover:text-content-1 active:scale-90 disabled:opacity-30 disabled:pointer-events-none";

  const pageCount = $derived(contentManager.pages.length);
  const current = $derived(contentManager.currentPage);
  const atEnd = $derived(current === pageCount - 1);

  function zoomBy(f: number) {
    canvasManager.zoomAround(canvasManager.width / 2, canvasManager.height / 2, f);
  }

  /*
   * The percentage: a tap goes back to 100 % (fitting the page is the focus
   * button). To type a zoom: double-click or right-click it, or hold it
   * with a pen or finger (a double tap with a pen is unreliable). Enter or
   * leaving the field applies; Escape cancels.
   */
  const HOLD_MS = 450;
  let editing = $state(false);
  let draft = $state("");
  let holdTimer = 0;
  let held = false;

  // The field opens empty, with the current zoom as placeholder: typing
  // enters the new value directly, without depending on a selection to
  // replace (a lost selection appends: "100" + "150" = 3200 % after
  // clamping). Empty means no change.
  function startEdit() {
    clearTimeout(holdTimer);
    draft = "";
    editing = true;
  }

  function finishEdit(apply: boolean) {
    if (!editing) return;
    editing = false;
    const percent = parseFloat(draft.replace(",", "."));
    if (apply && Number.isFinite(percent) && percent > 0) canvasManager.zoomTo(percent / 100);
  }

  function holdStart(e: PointerEvent) {
    held = false;
    if (e.pointerType === "mouse") return;
    holdTimer = window.setTimeout(() => {
      held = true;
      startEdit();
    }, HOLD_MS);
  }

  function focusField(node: HTMLInputElement) {
    node.focus();
  }

  /*
   * Zoom (left), pages (centre) and the presenter bar (right) share one
   * bottom row, so they never overlap. The right slot is at least as wide
   * as the zoom bar, which keeps the pages centred while there is room;
   * when there is not, the slot wraps away first, then the pages bar moves
   * above the zoom bar. The row's height is `canvasManager.controlsHeight`,
   * which the toolbar, the page rail and the lasso menu keep clear of.
   */
  let zoomWidth = $state(0);

  /** Open jot notes pointing to this page (read from jotStore only, never stored in .rnpf). */
  const pageJots = $derived(
    jotStore.forPage(contentManager.id, contentManager.page.id, tabManager.tab?.path, current + 1),
  );
  let jotsOpen = $state(false);
  $effect(() => {
    if (pageJots.length === 0) jotsOpen = false;
  });
</script>

<div
  class="absolute bottom-3 left-3 right-3 z-20 flex flex-row flex-wrap-reverse items-end justify-between gap-2 pointer-events-none"
  bind:clientHeight={canvasManager.controlsHeight}
>
<!-- Zoom: always visible, so "where did my page go" always has an answer. -->
<div
  class="flex flex-row items-center gap-0.5 p-1 rounded-2xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto"
  bind:clientWidth={zoomWidth}
>
  <button class={btn} onclick={() => zoomBy(1 / 1.25)} aria-label="Zoom out" title="Zoom out">
    <IconMinus size={20} />
  </button>
  {#if editing}
    <label class="h-11 min-w-14 px-1 flex flex-row items-center rounded-xl bg-base-3 ring-2 ring-primary">
      <input
        use:focusField
        class="w-10 bg-transparent text-sm font-semibold tabular-nums text-content-1 text-right outline-none placeholder:text-content-3"
        inputmode="decimal"
        aria-label="Zoom in percent"
        placeholder={String(Math.round(contentManager.zoom * 100))}
        bind:value={draft}
        onkeydown={(e) => {
          if (e.key === "Enter") finishEdit(true);
          else if (e.key === "Escape") finishEdit(false);
        }}
        onblur={() => finishEdit(true)}
      />
      <span class="text-sm font-semibold text-content-2">%</span>
    </label>
  {:else}
    <button
      class="h-11 px-1 min-w-14 rounded-xl text-sm font-semibold tabular-nums text-content-2 hover:bg-overlay/30 active:scale-95 transition-all"
      onpointerdown={holdStart}
      onpointerup={() => clearTimeout(holdTimer)}
      onpointerleave={() => clearTimeout(holdTimer)}
      onclick={() => {
        if (held) return; // the hold already opened the field
        canvasManager.zoomTo(1);
      }}
      ondblclick={startEdit}
      oncontextmenu={(e) => {
        e.preventDefault();
        startEdit();
      }}
      aria-label="Zoom {Math.round(contentManager.zoom * 100)} percent. Tap for 100 percent, hold or double-click to type a zoom"
      title="100 % (hold, double- or right-click to type a zoom)"
    >
      {Math.round(contentManager.zoom * 100)}%
    </button>
  {/if}
  <button class={btn} onclick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in">
    <IconPlus size={20} />
  </button>
  <button
    class={btn}
    onclick={() => canvasManager.fitPage()}
    aria-label={isFreeInfinite(contentManager.page) ? "Fit to content" : "Fit page"}
    title={isFreeInfinite(contentManager.page) ? "Fit to content (Ctrl+0)" : "Fit page (Ctrl+0)"}
  >
    <IconFocus2 size={20} />
  </button>
  <button
    class={btn}
    onclick={() => updateSettings({ dark_pages: !settingsStore.store.dark_pages })}
    aria-label={settingsStore.store.dark_pages ? "Show pages light" : "Show pages dark"}
    aria-pressed={settingsStore.store.dark_pages}
    title={settingsStore.store.dark_pages
      ? "Show pages in their real colours"
      : "Show pages dark (only on screen; exports stay as they are)"}
  >
    {#if settingsStore.store.dark_pages}<IconSun size={20} />{:else}<IconMoon size={20} />{/if}
  </button>
</div>

<!-- Pages: previous / where am I / next (or add, on the last page). -->
<div class="relative pointer-events-auto">
  {#if pageJots.length > 0 && jotsOpen}
    <div
      class="absolute bottom-full mb-2 right-0 w-64 p-2 rounded-2xl bg-base-1/85 backdrop-blur-md shadow-xl border border-content-1/10 flex flex-col gap-1"
      role="dialog"
      aria-label="Jot notes for this page"
    >
      <span class="px-2 py-1 text-xs font-semibold text-content-3 uppercase tracking-wide">
        Jot notes on this page
      </span>
      {#each pageJots as j (j.id)}
        <button
          type="button"
          class="flex flex-row items-start gap-2 px-2 py-1.5 rounded-xl text-left text-sm text-content-1 hover:bg-overlay/30 transition-colors"
          onclick={() => jotStore.toggleDone(j.id)}
          title="Click to check off"
        >
          <span class="mt-0.5 w-4 h-4 shrink-0 rounded border border-content-3 grid place-items-center text-primary">
            <IconCheck size={12} class="opacity-0 hover:opacity-100" />
          </span>
          <span class="flex-1 break-words">{j.text}</span>
        </button>
      {/each}
    </div>
  {/if}
<div
  class="flex flex-row items-center gap-0.5 p-1 rounded-2xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10"
>
  <button
    class={btn}
    disabled={current === 0}
    onclick={() => (contentManager.currentPage = current - 1)}
    aria-label="Previous page"
    title="Previous page (Page Up)"
  >
    <IconChevronLeft />
  </button>
  <button
    class="h-11 px-3 rounded-xl text-sm font-semibold text-content-2 hover:bg-overlay/30 active:scale-95 transition-all flex flex-row gap-2 items-center"
    onclick={() => overlayManager.setOpen("pages")}
    title="All pages (Ctrl+G)"
  >
    <IconLayoutGrid size={18} class="opacity-60" />
    <span class="tabular-nums">{current + 1} / {pageCount}</span>
  </button>
  <button
    class={[btn, contentManager.scroll && "text-primary bg-primary/15"]}
    disabled={!contentManager.scroll && !canvasManager.canScroll}
    onclick={() => canvasManager.setScroll(!contentManager.scroll)}
    aria-label="Scroll through pages"
    aria-pressed={contentManager.scroll}
    title={canvasManager.canScroll
      ? contentManager.scroll
        ? "Show one page at a time"
        : "Scroll through the pages, one below the other"
      : "Scrolling through pages needs fixed-size pages (this note has an endless or infinite page)"}
  >
    <IconLayoutRows size={20} />
  </button>
  <button
    class={[btn, contentManager.page.bookmarked && "text-warning"]}
    onclick={() => contentManager.toggleBookmark(current)}
    aria-label={contentManager.page.bookmarked ? "Remove bookmark" : "Bookmark this page"}
    aria-pressed={!!contentManager.page.bookmarked}
    title={contentManager.page.bookmarked
      ? "Remove the bookmark"
      : "Bookmark this page (jump to it from the Pages panel)"}
  >
    {#if contentManager.page.bookmarked}<IconStarFilled size={20} />{:else}<IconStar size={20} />{/if}
  </button>
  {#if pageJots.length > 0}
    <button
      class={[btn, "relative text-primary bg-primary/15"]}
      onclick={() => (jotsOpen = !jotsOpen)}
      aria-label="{pageJots.length} jot {pageJots.length === 1 ? 'note' : 'notes'} on this page"
      aria-expanded={jotsOpen}
      title="{pageJots.length} open jot {pageJots.length === 1 ? 'note' : 'notes'} referencing this page"
    >
      <IconNote size={20} />
      <span class="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-primary text-base-1 text-[10px] font-bold leading-4 text-center tabular-nums">
        {pageJots.length}
      </span>
    </button>
  {/if}
  <button
    class={btn}
    onclick={() => overlayManager.setOpen(`pagesettings-${current}`)}
    aria-label="Page setup"
    title="Page setup"
  >
    <IconSettings size={20} />
  </button>
  {#if atEnd}
    <button
      class={btn}
      onclick={() => contentManager.addPage()}
      aria-label="Add page"
      title="Add page"
    >
      <IconPlus />
    </button>
  {:else}
    <button
      class={btn}
      onclick={() => (contentManager.currentPage = current + 1)}
      aria-label="Next page"
      title="Next page (Page Down)"
    >
      <IconChevronRight />
    </button>
  {/if}
</div>
</div>

<!-- Right slot: the presenter bar while presenting, else empty. -->
<div class="flex flex-row justify-end" style:min-width="{zoomWidth}px">
  <PresenterBar />
</div>
</div>

