<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import {
    IconArrowsDiagonal,
    IconCopy,
    IconClipboard,
    IconColorPicker,
    IconCrop,
    IconPlus,
    IconScissors,
    IconFileArrowRight,
    IconArrowLeft,
    IconArrowRight,
    IconFilePlus,
    IconFlipHorizontal,
    IconFlipVertical,
    IconLineHeight,
    IconLock,
    IconRotate2,
    IconStack2,
    IconStackBack,
    IconStackBackward,
    IconStackForward,
    IconStackFront,
    IconTrash,
  } from "@tabler/icons-svelte";
  import type { Arrange } from "./arrange";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import Slider from "#lib/components/Slider.svelte";
  import { formatSize } from "#lib/util/format.ts";
  import { toolDef } from "./tools/registry";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { lassoManager } from "./state/lassoManager.svelte";
  import { fade } from "svelte/transition";
  import ColorPicker from "#lib/components/ColorPicker.svelte";
  import { untrack } from "svelte";
  import { blockClipboard } from "#lib/state/blockClipboard.svelte.ts";
  import FillPicker from "./FillPicker.svelte";
  import { IconBucketDroplet, IconPhoto } from "@tabler/icons-svelte";
  import { copySelectionImage } from "./export/export";
  import { cropDialog } from "./state/cropDialog.svelte";


  let height = $state(0);
  let width = $state(0);

  /** Distance kept from the edges of the view. */
  const GAP = 8;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  /** The selection's box on screen. */
  const box = $derived.by(() => {
    const b = lassoManager.boundingBox;
    if (!b) return { x: 0, y: 0, w: 0, h: 0 };
    const p = canvasManager.translateToAbsolute({ x: b.x, y: b.y });
    return { x: p.x, y: p.y, w: b.width * contentManager.zoom, h: b.height * contentManager.zoom };
  });
  /** How far down the menu and its popovers may reach: not over the zoom
   *  and page controls. */
  const floor = $derived(canvasManager.height - canvasManager.bottomInset);

  /*
   * The menu sits above the selection, centred on it; where that leaves the
   * view, below it; where neither fits (a selection taller than the view,
   * or one scrolled half out of it), over the selection at the nearest edge
   * of the view. Whatever the case it stays inside the view (a selection
   * scrolled out of sight keeps its menu at the edge it went past), and it
   * wraps into rows when the view is narrower than the menu.
   */
  /** The menu keeps clear of the handles outside the frame: the rotate
   *  handle below, and on a narrow frame the top edge handle above. */
  const handleRoom = $derived(lassoManager.rotateOffsetPx + 12);
  const topRoom = $derived(lassoManager.topHandleRoomPx);
  const position = $derived.by((): "top" | "bottom" | "over" => {
    if (box.y - topRoom - height >= GAP) return "top";
    if (box.y + box.h + handleRoom + height <= floor) return "bottom";
    return "over";
  });
  const topOffset = $derived(
    clamp(
      position === "top"
        ? box.y - topRoom - height
        : position === "bottom"
          ? box.y + box.h + handleRoom
          : box.y - height,
      GAP,
      Math.max(GAP, floor - height),
    ),
  );
  const leftOffset = $derived(
    clamp(box.x + (box.w - width) / 2, GAP, Math.max(GAP, canvasManager.width - width - GAP)),
  );

  /*
   * Colour: the same swatches as the toolbar (the highlighter's when only
   * highlighter ink is selected), and a custom picker under them. A swatch
   * is one undo step; so is one drag in the custom picker, which recolours
   * live.
   */
  const color = $derived(lassoManager.selectionColor);
  const paletteKey = $derived.by(() => {
    const blocks = Object.values(lassoManager.selection ?? {}).flatMap((e) => e.map(({ block }) => block));
    const highlighter = blocks.length > 0 && blocks.every((b) => b.type === "Stroke" && b.opacity < 1);
    return highlighter ? "highlighter_colors" : "colors";
  });
  const palette = $derived(settingsStore.store[paletteKey] ?? []);
  let colorOpen = $state(false);
  let customOpen = $state(false);
  let custom = $state("#000000");

  function openColor() {
    colorOpen = !colorOpen;
    widthOpen = arrangeOpen = moveOpen = fillOpen = false;
  }

  // Fill of the closed shapes in the selection (fills.ts).
  let fillOpen = $state(false);
  function openFill() {
    fillOpen = !fillOpen;
    widthOpen = arrangeOpen = moveOpen = colorOpen = false;
  }
  $effect(() => {
    if (!fillOpen) untrack(() => lassoManager.endRecolor());
  });
  function openCustom() {
    customOpen = !customOpen;
    if (customOpen) custom = color ?? "#000000";
  }
  function pickCustom(c: string) {
    custom = c;
    lassoManager.previewColor(c);
  }
  function saveCustom() {
    if (!palette.includes(custom)) updateSettings({ [paletteKey]: [...palette, custom] });
  }
  // Closing the popover ends a custom pick that is still open.
  $effect(() => {
    if (colorOpen) return;
    customOpen = false;
    untrack(() => lassoManager.endRecolor());
  });

  /*
   * Width of the selected ink. If every stroke has the same width, the
   * slider shows that width (half steps, like the pen); with mixed widths it
   * scales them all by a percentage, keeping their proportions. Either way
   * it works relative to the widths when the drag began, and one drag is
   * one undo step (`scaleWidth` / `endWidthChange`).
   */
  const PEN = toolDef("pen").size!;
  let widthOpen = $state(false);
  const widths = $derived(lassoManager.strokeWidths);
  const hasInk = $derived(widths.length > 0);
  /** The width all selected strokes share, or null if they differ. Always
   *  read from the strokes, so it is right after an undo, too. */
  const commonWidth = $derived(widths.every((w) => w === widths[0]) ? widths[0] : null);

  // During a drag the slider shows the dragged value, and scaling is
  // relative to the widths when the drag began; between drags it shows the
  // strokes' current width (or 100 % for mixed widths).
  let dragBase: number | null = null;
  let dragValue = $state<number>();
  const sliderValue = $derived(dragValue ?? commonWidth ?? 100);

  function openWidth() {
    widthOpen = !widthOpen;
    arrangeOpen = moveOpen = colorOpen = fillOpen = false;
  }

  // Drawing order within the layer (see arrange.ts).
  let arrangeOpen = $state(false);
  const ARRANGE: { how: Arrange; label: string; icon: typeof IconStackFront }[] = [
    { how: "front", label: "Bring to front", icon: IconStackFront },
    { how: "forward", label: "Bring forward", icon: IconStackForward },
    { how: "backward", label: "Send backward", icon: IconStackBackward },
    { how: "back", label: "Send to back", icon: IconStackBack },
  ];
  function openArrange() {
    arrangeOpen = !arrangeOpen;
    widthOpen = moveOpen = colorOpen = fillOpen = false;
  }

  // Moving the selection to another page (see movePage.ts).
  let moveOpen = $state(false);
  const pageCount = $derived(contentManager.pages.length);
  const here = $derived(contentManager.currentPage);
  function openMove() {
    moveOpen = !moveOpen;
    widthOpen = arrangeOpen = colorOpen = fillOpen = false;
  }
  function moveTo(to: number | "new") {
    moveOpen = false;
    lassoManager.moveSelectionToPage(to);
  }

  function changeWidth(v: number) {
    if (dragValue === undefined) dragBase = commonWidth;
    dragValue = v;
    lassoManager.scaleWidth(dragBase !== null ? v / dragBase : v / 100);
  }

  function endWidth() {
    lassoManager.endWidthChange();
    dragValue = undefined;
  }

  // The popover never covers the ink it changes, nor sits under the main
  // toolbar: with the menu above the selection it goes below the selection,
  // with the menu below it, below the menu.
  const below = $derived(position === "top" ? height + box.h + GAP : height + GAP);
  // Where that runs past the page controls at the bottom, it opens above
  // the menu instead, and failing that it is kept on screen (scrolling if
  // the view is too short for it). Sideways it is centred under the menu
  // and kept inside the view.
  /** Size of the open popover (only one is open at a time). */
  let popoverHeight = $state(0);
  let popoverWidth = $state(0);
  const maxPopover = $derived(Math.max(120, floor - 2 * GAP));
  const popoverTop = $derived.by(() => {
    if (topOffset + below + popoverHeight <= floor) return below;
    const above = -popoverHeight - GAP;
    if (topOffset + above >= GAP) return above;
    return Math.max(GAP - topOffset, floor - popoverHeight - topOffset);
  });
  const popoverLeft = $derived(
    clamp(
      (width - popoverWidth) / 2,
      GAP - leftOffset,
      Math.max(GAP - leftOffset, canvasManager.width - GAP - popoverWidth - leftOffset),
    ),
  );

  // Close the popovers with the selection.
  $effect(() => {
    if (!lassoManager.selection) widthOpen = arrangeOpen = moveOpen = colorOpen = fillOpen = false;
  });
</script>

{#snippet sep()}
  <div class="w-px self-stretch my-1 bg-content-1/10 shrink-0"></div>
{/snippet}

{#if !lassoManager.isSelecting && !lassoManager.isDraggingSelection && !lassoManager.scaling && !lassoManager.gesture && canvasManager.tool === "lasso"}
  <!--
    The bar and its popovers are siblings inside an unblurred wrapper: a
    backdrop-filter on a parent creates a backdrop root that prevents child
    popovers from blurring the canvas behind them.
  -->
  <div
    data-ui="true"
    transition:fade={{ duration: 100 }}
    class="absolute z-40 pointer-events-none"
    style="top: {topOffset}px; left: {leftOffset}px"
  >
    <div
      bind:clientHeight={height}
      bind:clientWidth={width}
      style:max-width="{Math.max(0, canvasManager.width - 2 * GAP)}px"
      class="p-2 rounded-xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-row flex-wrap gap-1 items-center w-max"
      role="group"
    >
    <!--
      Grouped by what they do, most used first: copies of the selection,
      then how it looks, where it sits, how gestures treat it, and Delete.
    -->
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => blockClipboard.cut()}
      aria-label="Cut selection"
      title="Cut (Ctrl+X)"
    >
      <IconScissors />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => blockClipboard.copy()}
      aria-label="Copy selection"
      title="Copy (Ctrl+C), also to paste into another notebook"
    >
      <IconClipboard />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => copySelectionImage()}
      aria-label="Copy as image"
      title="Copy as image, to paste into another app"
    >
      <IconPhoto />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => {
        e.stopPropagation();
        lassoManager.duplicateSelection();
      }}
      aria-label="Duplicate selection"
      title="Duplicate"
    >
      <IconCopy />
    </button>
    {@render sep()}
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        colorOpen ? "bg-primary/20" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={openColor}
      aria-label="Colour"
      aria-expanded={colorOpen}
      title="Colour"
    >
      <span
        class="block w-6 h-6 rounded-full border-2 border-content-3"
        style:background={color ?? "conic-gradient(#f38ba8, #f9e2af, #a6e3a1, #89b4fa, #cba6f7, #f38ba8)"}
      ></span>
    </button>
    {#if lassoManager.canFill}
      <button
        class={[
          "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
          fillOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
        ]}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={openFill}
        aria-label="Fill"
        aria-expanded={fillOpen}
        title="Fill of closed shapes"
      >
        <IconBucketDroplet />
      </button>
    {/if}
    {#if hasInk}
      <button
        class={[
          "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
          widthOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
        ]}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={openWidth}
        aria-label="Line width"
        aria-expanded={widthOpen}
        title="Line width"
      >
        <IconLineHeight />
      </button>
    {/if}
    {@render sep()}
    {#if lassoManager.selectedImage}
      {@const img = lassoManager.selectedImage}
      <button
        class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
        onpointerdown={(e) => e.stopPropagation()}
        onclick={() => {
          const src = contentManager.assets(img.asset);
          if (!src) return;
          cropDialog.open({
            title: "Crop image",
            src,
            initial: img.crop ?? null,
            onApply: (next) => lassoManager.cropSelectedImage(next),
          });
        }}
        aria-label="Crop image"
        title="Crop image"
      >
        <IconCrop />
      </button>
    {/if}
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => lassoManager.mirrorSelection("x")}
      aria-label="Flip horizontally"
      title="Flip horizontally"
    >
      <IconFlipHorizontal />
    </button>
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-overlay/30 active:scale-90 transition-all"
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => lassoManager.mirrorSelection("y")}
      aria-label="Flip vertically"
      title="Flip vertically"
    >
      <IconFlipVertical />
    </button>
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        arrangeOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={openArrange}
      aria-label="Arrange"
      aria-expanded={arrangeOpen}
      title="Arrange: bring to front or send to back within the layer"
    >
      <IconStack2 />
    </button>
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        moveOpen ? "bg-primary text-base-1" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={openMove}
      aria-label="Move to page"
      aria-expanded={moveOpen}
      title="Move to another page, at the same position"
    >
      <IconFileArrowRight />
    </button>
    {@render sep()}
    <!-- What the corner handles do with line widths and font sizes. -->
    <button
      class={[
        "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
        lassoManager.scaleWidths ? "bg-primary/20 text-primary" : "hover:bg-overlay/30",
      ]}
      onpointerdown={(e) => e.stopPropagation()}
      onclick={() => (lassoManager.scaleWidths = !lassoManager.scaleWidths)}
      aria-pressed={lassoManager.scaleWidths}
      aria-label="Scale line widths with the selection"
      title={lassoManager.scaleWidths
        ? "Scaling also scales line widths and text (tap to keep them)"
        : "Scaling keeps line widths and text size (tap to scale them too)"}
    >
      <IconArrowsDiagonal />
    </button>
    {#if settingsStore.store.transform_anywhere}
      <!-- Two-finger gestures: move and scale only, no accidental tilt. -->
      <button
        class={[
          "cursor-pointer p-2 rounded-lg active:scale-90 transition-all",
          lassoManager.rotationLock ? "bg-primary/20 text-primary" : "hover:bg-overlay/30",
        ]}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={() => (lassoManager.rotationLock = !lassoManager.rotationLock)}
        aria-pressed={lassoManager.rotationLock}
        aria-label="Lock rotation"
        title={lassoManager.rotationLock
          ? "Rotation locked: two fingers only move and scale (tap to unlock)"
          : "Two fingers also rotate (tap to lock rotation)"}
      >
        {#if lassoManager.rotationLock}<IconLock />{:else}<IconRotate2 />{/if}
      </button>
    {/if}
    <!-- Destructive, so last and apart from the rest. -->
    {@render sep()}
    <button
      class="cursor-pointer p-2 rounded-lg hover:bg-destructive/15 hover:text-destructive active:scale-90 transition-all"
      onpointerdown={(e) => {
        e.stopPropagation();
        lassoManager.deleteSelection();
      }}
      aria-label="Delete selection"
      title="Delete"
    >
      <IconTrash />
    </button>
    </div>
    {#if moveOpen}
      {@const row =
        "flex flex-row items-center gap-3 px-3 h-11 rounded-lg text-left hover:bg-overlay/30 active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none"}
      <div
        class="absolute w-64 p-1 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label="Move to page"
        onpointerdown={(e) => e.stopPropagation()}
      >
        <button class={row} disabled={here === 0} onclick={() => moveTo(here - 1)}>
          <IconArrowLeft size={20} /> <span>Previous page</span>
        </button>
        <button class={row} disabled={here >= pageCount - 1} onclick={() => moveTo(here + 1)}>
          <IconArrowRight size={20} /> <span>Next page</span>
        </button>
        <button class={row} onclick={() => moveTo("new")}>
          <IconFilePlus size={20} /> <span>New page after this one</span>
        </button>
        {#if pageCount > 2}
          <div class="mx-2 my-1 border-t border-content-1/10"></div>
          <span class="px-3 pt-1 text-sm text-content-3">Page</span>
          <div class="grid grid-cols-5 gap-1 p-1 max-h-48 overflow-y-auto">
            {#each contentManager.pages as p, i (p.id)}
              <button
                class="h-10 rounded-lg tabular-nums hover:bg-overlay/30 active:scale-95 transition-all disabled:bg-primary/15 disabled:text-primary"
                disabled={i === here}
                title={i === here ? "This page" : p.name}
                aria-label="Page {i + 1}"
                onclick={() => moveTo(i)}
              >
                {i + 1}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
    {#if colorOpen}
      {@const swatch = "w-11 h-11 shrink-0 grid place-items-center rounded-xl hover:bg-overlay/30 active:scale-90 transition-all"}
      <div
        class="absolute w-72 p-2 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col gap-2 overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label="Colour"
        onpointerdown={(e) => e.stopPropagation()}
      >
        <div class="flex flex-row flex-wrap gap-1">
          {#each palette as c, i (i)}
            {@const active = c === color}
            <button class={swatch} onclick={() => lassoManager.colorSelection(c)} aria-label="Colour {c}" aria-pressed={active} title={c}>
              <span
                class={[
                  "rounded-full transition-all border border-content-1/30",
                  active ? "w-7 h-7 ring-2 ring-primary ring-offset-2 ring-offset-base-1" : "w-6 h-6",
                ]}
                style="background-color: {c};"
              ></span>
            </button>
          {/each}
          <button
            class={[swatch, customOpen && "bg-primary/20 text-primary"]}
            onclick={openCustom}
            aria-label="Custom colour"
            aria-expanded={customOpen}
            title="Custom colour"
          >
            <IconColorPicker />
          </button>
        </div>
        {#if customOpen}
          <!-- One drag is one undo step: the pick ends when the pen lifts. -->
          <div
            class="flex flex-col gap-2 p-1"
            onpointerup={() => lassoManager.endRecolor()}
            onpointercancel={() => lassoManager.endRecolor()}
            role="presentation"
          >
            <ColorPicker compact bind:value={() => custom, pickCustom} />
            <button
              class="flex flex-row items-center justify-center gap-2 h-11 rounded-xl border-2 border-content-1/10 bg-base-2 text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all disabled:opacity-30 disabled:pointer-events-none"
              disabled={palette.includes(custom)}
              onclick={saveCustom}
            >
              <IconPlus size={20} /> <span>Add to palette</span>
            </button>
          </div>
        {/if}
      </div>
    {/if}
    {#if fillOpen && lassoManager.canFill}
      <div
        class="absolute w-64 p-2 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col gap-2 overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label="Fill"
        onpointerdown={(e) => e.stopPropagation()}
        onpointerup={() => lassoManager.endRecolor()}
        onpointercancel={() => lassoManager.endRecolor()}
      >
        <FillPicker
          value={lassoManager.selectionFill}
          palette={settingsStore.store.colors ?? []}
          ink={color ?? "#000000"}
          onchange={(f) => lassoManager.fillSelection(f, false)}
          oncommit={(f) => lassoManager.fillSelection(f, true)}
        />
      </div>
    {/if}
    {#if arrangeOpen}
      <div
        class="absolute w-56 p-1 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label="Arrange"
        onpointerdown={(e) => e.stopPropagation()}
      >
        {#each ARRANGE as a (a.how)}
          <button
            class="flex flex-row items-center gap-3 px-3 h-11 rounded-lg text-left hover:bg-overlay/30 active:scale-95 transition-all"
            onclick={() => lassoManager.arrangeSelection(a.how)}
          >
            <a.icon size={20} />
            <span>{a.label}</span>
          </button>
        {/each}
      </div>
    {/if}
    {#if widthOpen && hasInk}
      <div
        class="absolute w-64 p-3 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 pointer-events-auto flex flex-col gap-1 overflow-y-auto"
        style:top="{popoverTop}px"
        style:left="{popoverLeft}px"
        style:max-height="{maxPopover}px"
        bind:clientHeight={popoverHeight}
        bind:clientWidth={popoverWidth}
        role="group"
        aria-label="Line width"
        onpointerdown={(e) => e.stopPropagation()}
      >
        <div class="flex flex-row justify-between text-sm text-content-2">
          <span>{commonWidth !== null ? "Line width" : "Line width (mixed)"}</span>
          <span class="tabular-nums">
            {commonWidth !== null ? formatSize(sliderValue) : `${sliderValue} %`}
          </span>
        </div>
        {#if commonWidth !== null}
          <Slider
            label="Line width"
            min={PEN.min}
            max={PEN.max}
            step={PEN.step ?? 1}
            value={sliderValue}
            onchange={changeWidth}
            oncommit={endWidth}
          />
        {:else}
          <Slider
            label="Line width, percent of current"
            min={25}
            max={400}
            step={5}
            value={sliderValue}
            onchange={changeWidth}
            oncommit={endWidth}
          />
        {/if}
      </div>
    {/if}
  </div>
{/if}
