<script lang="ts">
  import {
    IconArrowBackUp,
    IconArrowForwardUp,
    IconGripHorizontal,
    IconGripVertical,
    IconPhotoPlus,
    IconBookmarkPlus,
    IconTrash,
    IconScissors,
    IconLassoPolygon,
    IconSquareDashed,
    IconScribbleOff,
    IconScribble,
    IconTypography,
    IconPhoto,
    IconPlus,
    IconChevronDown,
  } from "@tabler/icons-svelte";
  import { fade } from "svelte/transition";
  import ColorEditPopup from "#lib/components/ColorEditPopup.svelte";
  import Slider from "#lib/components/Slider.svelte";
  import { lassoManager } from "./state/lassoManager.svelte";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { textEditor } from "./state/textEditor.svelte";
  import { live, toolbarItems } from "#lib/slots/slots.svelte.ts";
  import { TOOL_IDS, toolDef, type Tool } from "./tools/registry";
  import { formatSize } from "#lib/util/format.ts";
  import { insertImageFile, pickFiles } from "./import/image";
  import { isPdf, pdfImport } from "./import/pdfImport.svelte";
  import { bytesToBase64, extractEmbeddedRnpf } from "./export/embed";
  import { commands } from "#lib/tauri/bindings.ts";
  import { openNotes } from "#lib/util/notes.svelte.ts";
  import type { PenPreset, ToolbarDock } from "#lib/tauri/bindings.ts";
  import { contextMenu, contextMenuState, type MenuItem } from "#lib/state/contextMenu.svelte.ts";
  import { isCurrentPreset, MAX_PRESETS, moveItem, presetDot, withoutPreset, withPreset } from "./presets";
  import { HoldReorder } from "./holdReorder.svelte";
  import { FIGURE_LABELS, FIGURES, figureIcon, type Figure } from "./figures";
  import FillPicker from "./FillPicker.svelte";
  import { TINT_OPACITY } from "./fills";
  import { toggleType } from "./lassoFilter";

  /*
   * A horizontal bar at the top centre: away from the palm of a right-handed
   * writer, and with room for colour and size, which the old radial menu had
   * no space for.
   *
   * Two parts. The main bar (tools, undo, insert, paste, ruler, presets)
   * shows the same buttons whatever tool is active, so it keeps its size and
   * the tools stay where the hand expects them. What depends on the tool
   * (colours, sizes, modes, the shape picker) is a second bar beside it, on
   * the side away from the edge; only that one changes on a tool switch.
   */


  // ---------------------------------------------------------------- docking
  //
  // The toolbar snaps to one edge of the editor (a setting). Drag the grip:
  // the bar follows the pointer, the nearest edge lights up, and on release
  // it docks there. Free placement was rejected on purpose: a floating bar
  // covers ink and gets lost on resize or rotation.

  const dock = $derived(settingsStore.store.toolbar_dock);
  const vertical = $derived(dock === "left" || dock === "right");

  const PLACEMENT: Record<ToolbarDock, string> = {
    top: "top-3 left-1/2 -translate-x-1/2 max-w-[calc(100%-1.5rem)]",
    bottom: "left-1/2 -translate-x-1/2 max-w-[calc(100%-1.5rem)]",
    left: "left-3 top-1/2 -translate-y-1/2",
    right: "right-3 top-1/2 -translate-y-1/2",
  };
  /*
   * Clear of the zoom/page controls at the bottom, whose height changes
   * when they wrap on a narrow window: docked at the bottom the bar sits
   * above them; docked at a side, centred, it leaves that much room at
   * both ends.
   */
  const placementStyle = $derived(
    dock === "bottom"
      ? `bottom: ${canvasManager.bottomInset}px;`
      : vertical
        ? `max-height: calc(100% - ${2 * canvasManager.bottomInset}px);`
        : "",
  );
  /** The tool's options bar, beside the main bar on the side away from the edge. */
  const OPTIONS: Record<ToolbarDock, string> = {
    top: "top-full mt-2 left-1/2 -translate-x-1/2",
    bottom: "bottom-full mb-2 left-1/2 -translate-x-1/2",
    left: "left-full ml-2 top-1/2 -translate-y-1/2",
    right: "right-full mr-2 top-1/2 -translate-y-1/2",
  };
  /** Popovers (custom size, shape picker), beyond the options bar. */
  const POPOVER: Record<ToolbarDock, string> = {
    top: "right-0 top-full mt-2",
    bottom: "right-0 bottom-full mb-2",
    left: "left-full ml-2 bottom-0",
    right: "right-full mr-2 bottom-0",
  };
  const ORDER: ToolbarDock[] = ["top", "right", "bottom", "left"];

  let root = $state<HTMLDivElement>();
  let moving = $state<{
    x: number;
    y: number;
    dx: number;
    dy: number;
    target: ToolbarDock;
    /** The editor area, captured at drag start: once the bar is `position:
     * fixed` its offsetParent is null and the area can't be looked up. */
    area: DOMRect;
  }>();

  function nearestEdge(x: number, y: number, r: DOMRect): ToolbarDock {
    const d: [ToolbarDock, number][] = [
      ["top", y - r.top],
      ["bottom", r.bottom - y],
      ["left", x - r.left],
      ["right", r.right - x],
    ];
    return d.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
  }

  function gripDown(e: PointerEvent) {
    if (!root) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const area = root.offsetParent?.getBoundingClientRect();
    if (!area) return;
    const r = root.getBoundingClientRect();
    moving = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, target: dock, area };
    sizeOpen = figureOpen = false;
  }

  function gripMove(e: PointerEvent) {
    if (!moving) return;
    moving.x = e.clientX;
    moving.y = e.clientY;
    moving.target = nearestEdge(e.clientX, e.clientY, moving.area);
  }

  function gripUp() {
    if (!moving) return;
    const { target } = moving;
    moving = undefined;
    if (target !== dock) updateSettings({ toolbar_dock: target });
  }

  /** Keyboard: Enter/Space on the grip moves the bar to the next edge. */
  function gripKey(e: KeyboardEvent) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    updateSettings({ toolbar_dock: ORDER[(ORDER.indexOf(dock) + 1) % ORDER.length] });
  }

  const btnBase =
    "w-11 h-11 shrink-0 grid place-items-center rounded-xl transition-all active:scale-90 disabled:opacity-30 disabled:pointer-events-none";
  const btnIdle = "text-content-2 hover:bg-overlay/30 hover:text-content-1";
  const btn = `${btnBase} ${btnIdle}`;
  const btnOn = (active: boolean) =>
    `${btnBase} ${active ? "bg-primary text-base-1" : btnIdle}`;

  const def = $derived(toolDef(canvasManager.tool));
  /** The active tool's swatches (pen/text share one set, highlighter has its own). */
  const palette = $derived(def.palette);
  const colors = $derived(palette ? (settingsStore.store[palette] ?? []) : []);
  const history = $derived(tabManager.tab?.history);

  /*
   * The swatches scroll in their own strip, about six long, so a long
   * palette does not push the rest of the toolbar away. Its ends fade where
   * more swatches are hidden; the active one is scrolled into view, and a
   * mouse wheel scrolls a horizontal strip sideways.
   */
  let strip = $state<HTMLElement>();
  const FADE = 16;
  function updateFade() {
    if (!strip) return;
    const pos = vertical ? strip.scrollTop : strip.scrollLeft;
    const max = vertical ? strip.scrollHeight - strip.clientHeight : strip.scrollWidth - strip.clientWidth;
    strip.style.setProperty("--fade-start", pos > 1 ? `${FADE}px` : "0px");
    strip.style.setProperty("--fade-end", pos < max - 1 ? `${FADE}px` : "0px");
  }
  $effect(() => {
    void colors.length;
    void vertical;
    void canvasManager.color;
    if (!strip) return;
    // Only the strip scrolls: scrollIntoView would also scroll the toolbar
    // itself (in a small window) and push the tools out of sight.
    const active = strip.querySelector('[aria-pressed="true"]');
    if (active) {
      const a = active.getBoundingClientRect();
      const s = strip.getBoundingClientRect();
      if (vertical) strip.scrollTop += Math.min(0, a.top - s.top) + Math.max(0, a.bottom - s.bottom);
      else strip.scrollLeft += Math.min(0, a.left - s.left) + Math.max(0, a.right - s.right);
    }
    updateFade();
  });
  // Not `onwheel`: Svelte adds that as passive, which ignores preventDefault.
  $effect(() => {
    const el = strip;
    if (!el) return;
    el.addEventListener("wheel", stripWheel, { passive: false });
    return () => el.removeEventListener("wheel", stripWheel);
  });
  function stripWheel(e: WheelEvent) {
    if (vertical || !strip || e.deltaX || strip.scrollWidth <= strip.clientWidth) return;
    e.preventDefault();
    strip.scrollLeft += e.deltaY;
  }

  /** Index of the swatch open in the edit popup, or null when closed. */
  let editingIndex = $state<number | null>(null);
  let sizeOpen = $state(false);
  let figureOpen = $state(false);
  let fillOpen = $state(false);
  /** The active tool has something to set (the laser has nothing). */
  const hasOptions = $derived(!!palette || !!def.size || canvasManager.tool === "lasso");

  function selectTool(t: Tool) {
    canvasManager.tool = t;
    sizeOpen = figureOpen = fillOpen = false;
    // The palette changes with the tool, so an open swatch editor would
    // point at the wrong list.
    if (editingIndex !== null) closeEditor();
  }

  function setColor(c: string) {
    canvasManager.color = c;
    // Recolour the open text box too; the toolbar does not steal its focus.
    if (textEditor.draft) textEditor.draft.color = c;
  }

  // Pen presets (presets.ts): stored in Settings, so every notebook and
  // window has the same ones.
  const presets = $derived(settingsStore.store.pen_presets);
  /** The pen in use, as a preset; undefined for tools that have none. */
  const current = $derived.by((): PenPreset | undefined => {
    const tool = canvasManager.tool;
    if (tool !== "pen" && tool !== "highlighter") return undefined;
    return { tool, color: canvasManager.color, size: canvasManager.size };
  });
  const canSavePreset = $derived(
    !!current && presets.length < MAX_PRESETS && !presets.some((p) => isCurrentPreset(p, current!)),
  );

  function presetLabel(p: PenPreset) {
    return `${p.tool === "pen" ? "Pen" : "Highlighter"} ${p.color}, width ${formatSize(p.size)}`;
  }

  function applyPreset(p: PenPreset) {
    selectTool(p.tool);
    canvasManager.color = p.color;
    canvasManager.size = p.size;
  }

  function savePreset() {
    if (current) updateSettings({ pen_presets: withPreset(presets, current) });
  }

  function presetMenu(i: number): MenuItem[] {
    return [
      {
        label: "Remove preset",
        icon: IconTrash,
        destructive: true,
        onSelect: () => updateSettings({ pen_presets: withoutPreset(presets, i) }),
      },
    ];
  }

  function setSize(v: number) {
    canvasManager.size = v;
    if (canvasManager.tool === "text" && textEditor.draft)
      textEditor.draft.fontSize = v;
  }

  // Keep the drawing colour following the swatch while it is edited.
  $effect(() => {
    if (editingIndex !== null && colors[editingIndex])
      setColor(colors[editingIndex]);
  });

  async function persistColors() {
    if (!palette) return;
    await updateSettings({ [palette]: $state.snapshot(settingsStore.store[palette]) });
  }

  function addColor() {
    if (!palette) return;
    settingsStore.store[palette].push(canvasManager.color || "#000000");
    editingIndex = settingsStore.store[palette].length - 1;
  }

  function closeEditor() {
    editingIndex = null;
    persistColors();
  }

  function deleteColor() {
    if (editingIndex === null || !palette) return;
    settingsStore.store[palette].splice(editingIndex, 1);
    editingIndex = null;
    persistColors();
  }

  // Swatches: tap selects, tapping the active one edits. Holding one (pen or
  // finger) or dragging it (mouse) reorders the strip; a right-click, or a
  // hold released in place, edits it.
  const swatchReorder = new HoldReorder({
    onMove: (from, to) => {
      if (!palette) return;
      settingsStore.store[palette] = moveItem(settingsStore.store[palette], from, to);
      persistColors();
    },
    onHold: (i) => (editingIndex = i),
    scroller: () => strip,
  });

  function swatchClick(i: number, color: string) {
    if (canvasManager.color === color) editingIndex = i;
    else setColor(color);
  }

  // Pen presets: tap applies; hold-and-drag (or a mouse drag) reorders; a
  // right-click, or a hold released in place, opens the remove menu.
  const presetReorder = new HoldReorder({
    onMove: (from, to) => updateSettings({ pen_presets: moveItem(presets, from, to) }),
    onHold: (i, x, y) => {
      if (presets[i]) contextMenuState.show(x, y, presetMenu(i), presetLabel(presets[i]));
    },
  });

  /** Effective width presets for the active tool (3 customizable slots for pen/highlighter/shapes). */
  const sizePresets = $derived.by(() => {
    const spec = def.size;
    if (!spec) return [];
    const saved = spec.presetsKey ? settingsStore.store[spec.presetsKey] : undefined;
    if (saved && saved.length === spec.presets.length) {
      return saved.map((v) => Math.min(spec.max, Math.max(spec.min, v)));
    }
    return spec.presets;
  });

  function setSizePreset(slot: number, value: number) {
    const spec = def.size;
    if (!spec?.presetsKey) return;
    const next = [...sizePresets];
    next[slot] = Math.min(spec.max, Math.max(spec.min, value));
    updateSettings({ [spec.presetsKey]: next });
  }

  function resetSizePresets() {
    const spec = def.size;
    if (!spec?.presetsKey) return;
    updateSettings({ [spec.presetsKey]: [...spec.presets] });
  }

  function sizePresetMenu(slot: number, presetVal: number): MenuItem[] {
    const spec = def.size;
    if (!spec?.presetsKey) return [];
    const items: MenuItem[] = [];
    if (canvasManager.size !== presetVal) {
      items.push({
        label: `Set to current (${formatSize(canvasManager.size)})`,
        onSelect: () => setSizePreset(slot, canvasManager.size),
      });
    }
    items.push({
      label: "Reset default sizes",
      onSelect: resetSizePresets,
    });
    return items;
  }

  async function insertImage() {
    const [file] = await pickFiles("image/*,application/pdf,.pdf");
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    const embedded = extractEmbeddedRnpf(buf, file.type || file.name);
    if (
      embedded &&
      window.confirm(
        `"${file.name}" contains an editable RedNotes notebook. Open it as a notebook instead of inserting it?`,
      )
    ) {
      const opened = await commands.openEmbeddedNote(bytesToBase64(embedded));
      if (opened) {
        openNotes([opened]);
        return;
      }
    }
    // A PDF opens the page picker; an image goes straight in.
    if (isPdf(file)) await pdfImport.start(file);
    else await insertImageFile(file);
  }

  function selectFigure(f: Figure) {
    canvasManager.figure = f;
    figureOpen = false;
  }

  /** Dot size for a size preset, scaled across the preset range into 6–20 px. */
  function dot(v: number) {
    const s = def.size!;
    const hi = Math.max(...sizePresets, s.min + 1);
    const t = Math.min(1, Math.max(0, (v - s.min) / (hi - s.min)));
    return 6 + t * 14;
  }
</script>

{#snippet figureGlyph(f: Figure)}
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#each figureIcon(f) as d, i (i)}<path {d} />{/each}
  </svg>
{/snippet}

{#snippet sep()}
  <div
    class={[
      "self-stretch bg-content-1/10 shrink-0",
      vertical ? "h-px mx-1" : "w-px my-1",
    ]}
  ></div>
{/snippet}

{#if moving}
  <!-- Drop targets: the edge the toolbar will dock to lights up. -->
  <div class="absolute inset-0 z-20 pointer-events-none" aria-hidden="true">
    {#each ORDER as edge (edge)}
      <div
        class={[
          "absolute rounded-full transition-all",
          edge === "top" && "top-1 left-1/4 right-1/4 h-1.5",
          edge === "bottom" && "bottom-1 left-1/4 right-1/4 h-1.5",
          edge === "left" && "left-1 top-1/4 bottom-1/4 w-1.5",
          edge === "right" && "right-1 top-1/4 bottom-1/4 w-1.5",
          moving.target === edge ? "bg-primary" : "bg-content-1/15",
        ]}
      ></div>
    {/each}
  </div>
{/if}

<!--
  mousedown is prevented so pressing a button never steals focus from an open
  text box (which would commit it before the colour/size change lands).
-->
<div
  bind:this={root}
  class={[
    "z-30 flex",
    vertical ? "flex-col" : "flex-row",
    moving ? "fixed opacity-90" : `absolute ${PLACEMENT[dock]}`,
  ]}
  style={moving ? `left: ${moving.x - moving.dx}px; top: ${moving.y - moving.dy}px;` : placementStyle}
  role="toolbar"
  aria-label="Editor tools"
  aria-orientation={vertical ? "vertical" : "horizontal"}
  tabindex="-1"
  onmousedown={(e) => {
    if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
  }}
>
  <div
    class={[
      "flex items-center gap-1 p-1.5 rounded-2xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10 hide-scrollbars",
      // min-h-0/min-w-0 let the bar shrink inside the wrapper's max size and
      // scroll instead of running into the zoom controls.
      vertical ? "flex-col overflow-y-auto min-h-0" : "flex-row overflow-x-auto min-w-0",
    ]}
  >
    <button
      class={[
        "shrink-0 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 touch-none",
        moving ? "cursor-grabbing" : "cursor-grab",
        vertical ? "w-11 h-6" : "w-6 h-11",
      ]}
      aria-label="Move toolbar (Enter moves it to the next edge)"
      title="Drag to dock the toolbar to another edge"
      onpointerdown={gripDown}
      onpointermove={gripMove}
      onpointerup={gripUp}
      onpointercancel={gripUp}
      onkeydown={gripKey}
    >
      {#if vertical}<IconGripHorizontal size={18} />{:else}<IconGripVertical size={18} />{/if}
    </button>
    <button
      class={btn}
      disabled={!history?.canUndo}
      onclick={() => tabManager.undo()}
      aria-label="Undo"
      title={history?.undoLabel ? `Undo ${history.undoLabel}` : "Undo"}
    >
      <IconArrowBackUp />
    </button>
    <button
      class={btn}
      disabled={!history?.canRedo}
      onclick={() => tabManager.redo()}
      aria-label="Redo"
      title={history?.redoLabel ? `Redo ${history.redoLabel}` : "Redo"}
    >
      <IconArrowForwardUp />
    </button>

    {@render sep()}

    {#each TOOL_IDS as id (id)}
      {@const t = toolDef(id)}
      {@const active = canvasManager.tool === id}
      <button
        class={btnOn(active)}
        onclick={() => selectTool(id)}
        aria-label={t.label}
        aria-pressed={active}
        title={t.label}
      >
        <t.icon />
      </button>
    {/each}
    <button
      class={btn}
      onclick={insertImage}
      aria-label="Insert image or PDF"
      title="Insert image or PDF"
    >
      <IconPhotoPlus />
    </button>
    {#each toolbarItems.items as item (item.id)}
      {@const active = item.active?.()}
      <button
        class={item.active ? btnOn(!!active) : btn}
        disabled={item.disabled?.()}
        onclick={() => item.run()}
        aria-label={item.label}
        aria-pressed={item.active ? !!active : undefined}
        title={item.title ? live(item.title) : item.label}
      >
        <item.icon />
      </button>
    {/each}

    <!-- Pen presets: one tap switches tool, colour and width together, from any tool.
         Saving one is in the pen's options, so this part only changes when a preset does. -->
    {#if presets.length}
      {@render sep()}
      {#each presets as p, i (`${i}-${p.tool}-${p.color}-${p.size}`)}
        {@const active = current && isCurrentPreset(p, current)}
        {@const isDragging = presetReorder.from === i}
        {@const isDropTarget = presetReorder.dragging && presetReorder.over === i && !isDragging}
        <button
          use:presetReorder.item={i}
          class={[
            btnOn(!!active),
            "touch-none",
            isDragging && "scale-110 opacity-75 cursor-grabbing",
            isDropTarget && "ring-2 ring-primary/70 bg-primary/15",
          ]}
          onclick={() => applyPreset(p)}
          aria-label={presetLabel(p)}
          aria-pressed={!!active}
          title={`${presetLabel(p)} (hold to move or remove)`}
        >
          <span
            class={["shrink-0 pointer-events-none", p.tool === "highlighter" ? "rounded-sm opacity-60" : "rounded-full"]}
            style="background-color: {p.color}; width: {presetDot(p.size)}px; height: {p.tool === 'highlighter' ? Math.max(6, presetDot(p.size) / 2) : presetDot(p.size)}px;"
          ></span>
        </button>
      {/each}
    {/if}
  </div>

  {#if hasOptions && !moving}
    <div class="absolute {OPTIONS[dock]}">
      <div
        class={[
          "flex items-center gap-1 p-1.5 rounded-2xl bg-base-1/80 backdrop-blur-md shadow-lg border border-content-1/10 hide-scrollbars",
          vertical
            ? "flex-col overflow-y-auto"
            : "flex-row overflow-x-auto max-w-[calc(100vw-1.5rem)]",
        ]}
        style:max-height={vertical ? `calc(100vh - ${2 * canvasManager.bottomInset + 96}px)` : undefined}
        role="group"
        aria-label="{def.label} options"
      >
        {#if canvasManager.tool === "shape"}
          {@const f = canvasManager.figure}
          <button
            class={[
              "h-11 shrink-0 flex items-center justify-center gap-0.5 rounded-xl transition-all active:scale-90",
              vertical ? "w-11" : "px-2",
              figureOpen ? "bg-primary text-base-1" : btnIdle,
            ]}
            onclick={() => {
              figureOpen = !figureOpen;
              sizeOpen = fillOpen = false;
            }}
            aria-label="Shape: {FIGURE_LABELS[f]}"
            aria-expanded={figureOpen}
            title="Shape: {FIGURE_LABELS[f]}"
          >
            {@render figureGlyph(f)}
            {#if !vertical}<IconChevronDown size={14} />{/if}
          </button>
          <!-- Fill of new rectangles, ellipses and triangles (also hold-to-snap ones). -->
          {@const fill = canvasManager.shapeFill}
          {@const fillColor = fill.mode === "custom" ? fill.color : canvasManager.color}
          <button
            class={btnOn(fillOpen)}
            onclick={() => {
              fillOpen = !fillOpen;
              sizeOpen = figureOpen = false;
            }}
            aria-label="Fill: {fill.mode === 'none' ? 'none' : fill.mode === 'tint' ? 'tint' : 'colour'}"
            aria-expanded={fillOpen}
            title="Fill of closed shapes"
          >
            <span
              class={["w-6 h-6 rounded-md border-2", fill.mode === "none" && "border-dashed opacity-60"]}
              style:border-color={fill.mode === "none" ? "currentColor" : canvasManager.color}
              style:background-color={fill.mode === "none"
                ? undefined
                : `color-mix(in srgb, ${fillColor} ${(fill.mode === "tint" ? TINT_OPACITY : fill.opacity) * 100}%, transparent)`}
            ></span>
          </button>
          {@render sep()}
        {/if}

        {#if canvasManager.tool === "lasso"}
          {#each [["touch", "Select what the loop touches", IconLassoPolygon], ["contain", "Select only what is entirely inside the loop", IconSquareDashed]] as const as [mode, label, Icon] (mode)}
            {@const active = lassoManager.lassoMode === mode}
            <button
              class={btnOn(active)}
              onclick={() => (lassoManager.lassoMode = mode)}
              aria-label={label}
              aria-pressed={active}
              title={label}
            >
              <Icon />
            </button>
          {/each}
          {@render sep()}
          {#each [["Stroke", "Select strokes", IconScribble], ["Text", "Select text", IconTypography], ["Image", "Select images", IconPhoto]] as const as [type, label, Icon] (type)}
            {@const active = lassoManager.lassoTypes.includes(type)}
            <button
              class={btnOn(active)}
              onclick={() => (lassoManager.lassoTypes = toggleType(lassoManager.lassoTypes, type))}
              aria-label={label}
              aria-pressed={active}
              title={label}
            >
              <Icon />
            </button>
          {/each}
        {/if}

        {#if canvasManager.tool === "eraser"}
          {#each [["partial", "Erase what you touch", IconScissors], ["stroke", "Erase whole strokes", IconScribbleOff]] as const as [mode, label, Icon] (mode)}
            {@const active = canvasManager.eraserMode === mode}
            <button
              class={btnOn(active)}
              onclick={() => (canvasManager.eraserMode = mode)}
              aria-label={label}
              aria-pressed={active}
              title={label}
            >
              <Icon />
            </button>
          {/each}
          {@render sep()}
        {/if}

        {#if palette}
          <div
            bind:this={strip}
            class={[
              // Pen and finger drags scroll it by hand (`HoldReorder`).
              "flex items-center gap-1 shrink-0 hide-scrollbars touch-none",
              vertical ? "flex-col max-h-72 overflow-y-auto scroll-fade-y" : "flex-row max-w-72 overflow-x-auto scroll-fade-x",
            ]}
            onscroll={updateFade}
            role="group"
            aria-label="Colours"
          >
            {#each colors as color, i (i)}
              {@const active = color === canvasManager.color}
              {@const isDragging = swatchReorder.from === i}
              {@const isDropTarget = swatchReorder.dragging && swatchReorder.over === i && !isDragging}
              <button
                use:swatchReorder.item={i}
                class={[
                  "w-11 h-11 shrink-0 grid place-items-center rounded-xl active:scale-90 transition-all",
                  isDragging && "scale-110 opacity-75 cursor-grabbing",
                  isDropTarget && "ring-2 ring-primary/70 bg-primary/15",
                ]}
                onclick={() => swatchClick(i, color)}
                aria-label="Colour {color}{active ? ', tap again to edit' : ''}"
                aria-pressed={active}
                title={active ? "Tap again to edit, hold to move" : `${color} (hold to move or edit)`}
              >
                <span
                  class={[
                    "rounded-full transition-all border border-content-1/30 pointer-events-none",
                    active ? "w-7 h-7 ring-2 ring-primary ring-offset-2 ring-offset-base-1" : "w-6 h-6",
                  ]}
                  style="background-color: {color};"
                ></span>
              </button>
            {/each}
          </div>
          <button
            class={btn}
            onclick={addColor}
            aria-label="Add colour"
            title="Add colour"
          >
            <IconPlus />
          </button>
          {#if def.size}{@render sep()}{/if}
        {/if}

        {#if def.size}
          {@const spec = def.size}
          {#each sizePresets as v, slot (slot)}
            {@const active = canvasManager.size === v}
            <button
              class={btnOn(active)}
              use:contextMenu={() => ({
                title: `${spec.label} preset ${slot + 1} (${formatSize(v)})`,
                items: sizePresetMenu(slot, v),
              })}
              onclick={() => setSize(v)}
              aria-label="{spec.label} {formatSize(v)}"
              aria-pressed={active}
              title={spec.presetsKey
                ? `${spec.label}: ${formatSize(v)} (hold or right-click to customize)`
                : `${spec.label}: ${formatSize(v)}`}
            >
              <span
                class="rounded-full bg-current"
                style="width: {dot(v)}px; height: {dot(v)}px;"
              ></span>
            </button>
          {/each}
          <button
            class={[
              "h-11 min-w-11 px-2 shrink-0 rounded-xl text-sm font-semibold tabular-nums transition-all active:scale-95",
              sizeOpen || !sizePresets.includes(canvasManager.size)
                ? "bg-primary text-base-1"
                : "hover:bg-overlay/30 text-content-2",
            ]}
            onclick={() => {
              sizeOpen = !sizeOpen;
              figureOpen = false;
            }}
            aria-label="Custom {spec.label.toLowerCase()}"
            aria-expanded={sizeOpen}
            title="Custom {spec.label.toLowerCase()}"
          >
            {formatSize(canvasManager.size)}
          </button>
        {/if}

        {#if current}
          {@render sep()}
          <button
            class={btn}
            disabled={!canSavePreset}
            onclick={savePreset}
            aria-label="Save this pen as a preset"
            title={canSavePreset
              ? "Save this pen as a preset"
              : presets.length >= MAX_PRESETS
                ? `At most ${MAX_PRESETS} presets (hold one to remove it)`
                : "This pen is already a preset"}
          >
            <IconBookmarkPlus />
          </button>
        {/if}
      </div>

      {#if sizeOpen && def.size}
        {@const spec = def.size}
        <div
          transition:fade={{ duration: 100 }}
          class="absolute {POPOVER[dock]} p-3 w-64 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 flex flex-col gap-2"
        >
          <div class="flex flex-row justify-between text-sm text-content-2">
            <span>{spec.label}</span>
            <span class="tabular-nums">{formatSize(canvasManager.size)}</span>
          </div>
          <Slider
            label={spec.label}
            min={spec.min}
            max={spec.max}
            step={spec.step ?? 1}
            value={canvasManager.size}
            onchange={setSize}
          />
          {#if spec.presetsKey}
            <div class="flex flex-col gap-1.5 pt-1 border-t border-content-1/10">
              <div class="flex items-center justify-between text-xs text-content-3">
                <span>Save {formatSize(canvasManager.size)} to preset</span>
                <button
                  class="hover:text-content-1 transition-colors"
                  onclick={resetSizePresets}
                >
                  Reset
                </button>
              </div>
              <div class="grid grid-cols-3 gap-1">
                {#each sizePresets as v, slot (slot)}
                  <button
                    class="h-8 rounded-lg bg-base-2 hover:bg-overlay/30 active:scale-95 transition-all text-xs font-medium tabular-nums text-content-2 hover:text-content-1"
                    onclick={() => setSizePreset(slot, canvasManager.size)}
                    title="Replace preset {slot + 1} ({formatSize(v)}) with {formatSize(canvasManager.size)}"
                  >
                    {formatSize(v)}
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      {/if}

      {#if fillOpen && canvasManager.tool === "shape"}
        <div
          transition:fade={{ duration: 100 }}
          class="absolute {POPOVER[dock]} p-2 w-64 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10"
          role="group"
          aria-label="Fill"
        >
          <FillPicker
            value={canvasManager.shapeFill}
            palette={settingsStore.store.colors ?? []}
            ink={canvasManager.color}
            onchange={(f) => {
              canvasManager.shapeFill = f;
            }}
          />
        </div>
      {/if}

      {#if figureOpen && canvasManager.tool === "shape"}
        <div
          transition:fade={{ duration: 100 }}
          class="absolute {POPOVER[dock]} p-1.5 rounded-xl bg-base-1/85 backdrop-blur-md shadow-lg border border-content-1/10 grid grid-cols-3 gap-1"
          role="group"
          aria-label="Shapes"
        >
          {#each FIGURES as f (f)}
            {@const active = canvasManager.figure === f}
            <button
              class={btnOn(active)}
              onclick={() => selectFigure(f)}
              aria-label={FIGURE_LABELS[f]}
              aria-pressed={active}
              title={FIGURE_LABELS[f]}
            >
              {@render figureGlyph(f)}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>

{#if editingIndex !== null && palette}
  {@const idx = editingIndex}
  <ColorEditPopup
    bind:value={settingsStore.store[palette][idx]}
    canDelete={colors.length > 1}
    onClose={closeEditor}
    onDelete={deleteColor}
  />
{/if}

