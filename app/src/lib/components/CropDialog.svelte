<script lang="ts">
  import { IconCheck, IconRotate } from "@tabler/icons-svelte";
  import Overlay from "./Overlay.svelte";
  import { cropDialog } from "#lib/editor/state/cropDialog.svelte.ts";
  import { FULL_CROP, isFullCrop, MIN_CROP_SPAN, normalizeCrop } from "#lib/editor/crop.ts";
  import type { CropRect } from "#lib/tauri/bindings.ts";

  const req = $derived(cropDialog.current);

  let rect = $state<CropRect>({ ...FULL_CROP });
  let stage = $state<HTMLDivElement>();

  $effect(() => {
    if (!req) return;
    rect = req.initial ? { ...req.initial } : { ...FULL_CROP };
  });

  type DragMode = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";
  let drag: { mode: DragMode; sx: number; sy: number; start: CropRect; w: number; h: number } | undefined;

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  function startDrag(e: PointerEvent, mode: DragMode) {
    if (!stage || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const box = stage.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return;
    drag = { mode, sx: e.clientX, sy: e.clientY, start: { ...rect }, w: box.width, h: box.height };
  }

  function moveDrag(e: PointerEvent) {
    if (!drag) return;
    const dx = (e.clientX - drag.sx) / drag.w;
    const dy = (e.clientY - drag.sy) / drag.h;
    const s = drag.start;

    if (drag.mode === "move") {
      rect = {
        x: clamp(s.x + dx, 0, 1 - s.width),
        y: clamp(s.y + dy, 0, 1 - s.height),
        width: s.width,
        height: s.height,
      };
      return;
    }

    let left = s.x;
    let right = s.x + s.width;
    let top = s.y;
    let bottom = s.y + s.height;

    if (drag.mode.includes("w")) left = clamp(s.x + dx, 0, right - MIN_CROP_SPAN);
    if (drag.mode.includes("e")) right = clamp(s.x + s.width + dx, left + MIN_CROP_SPAN, 1);
    if (drag.mode.includes("n")) top = clamp(s.y + dy, 0, bottom - MIN_CROP_SPAN);
    if (drag.mode.includes("s")) bottom = clamp(s.y + s.height + dy, top + MIN_CROP_SPAN, 1);

    rect = { x: left, y: top, width: right - left, height: bottom - top };
  }

  function endDrag() {
    drag = undefined;
  }

  function reset() {
    rect = { ...FULL_CROP };
  }

  function apply() {
    if (!req) return;
    const next = normalizeCrop(rect);
    const cb = req.onApply;
    cropDialog.close();
    cb(next);
  }

  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  const full = $derived(isFullCrop(rect));

  const CORNERS: { mode: DragMode; cls: string; cursor: string }[] = [
    { mode: "nw", cls: "-top-3 -left-3", cursor: "cursor-nwse-resize" },
    { mode: "ne", cls: "-top-3 -right-3", cursor: "cursor-nesw-resize" },
    { mode: "sw", cls: "-bottom-3 -left-3", cursor: "cursor-nesw-resize" },
    { mode: "se", cls: "-bottom-3 -right-3", cursor: "cursor-nwse-resize" },
  ];
  const EDGES: { mode: DragMode; cls: string; bar: string; cursor: string }[] = [
    { mode: "n", cls: "-top-3 left-1/2 -translate-x-1/2 w-12 h-6", bar: "w-7 h-1.5", cursor: "cursor-ns-resize" },
    { mode: "s", cls: "-bottom-3 left-1/2 -translate-x-1/2 w-12 h-6", bar: "w-7 h-1.5", cursor: "cursor-ns-resize" },
    { mode: "w", cls: "-left-3 top-1/2 -translate-y-1/2 w-6 h-12", bar: "w-1.5 h-7", cursor: "cursor-ew-resize" },
    { mode: "e", cls: "-right-3 top-1/2 -translate-y-1/2 w-6 h-12", bar: "w-1.5 h-7", cursor: "cursor-ew-resize" },
  ];
</script>

<Overlay visible={!!req} closeCb={() => cropDialog.close()} title={req?.title ?? "Crop"} minHeight>
  {#if req}
    <div class="flex flex-col gap-4">
      <div class="w-full rounded-xl bg-base-3 p-4 grid place-items-center overflow-hidden select-none">
        <div bind:this={stage} class="relative inline-block max-w-full">
          <img
            src={req.src}
            alt=""
            draggable="false"
            class="block max-w-full max-h-[55vh] w-auto h-auto object-contain select-none pointer-events-none"
          />

          <!-- Dimmed scrim outside the crop box (4 strips around the hole). -->
          <div
            class="absolute left-0 right-0 top-0 bg-black/55 pointer-events-none"
            style:height={pct(rect.y)}
          ></div>
          <div
            class="absolute left-0 right-0 bottom-0 bg-black/55 pointer-events-none"
            style:top={pct(rect.y + rect.height)}
          ></div>
          <div
            class="absolute left-0 bg-black/55 pointer-events-none"
            style:top={pct(rect.y)}
            style:height={pct(rect.height)}
            style:width={pct(rect.x)}
          ></div>
          <div
            class="absolute right-0 bg-black/55 pointer-events-none"
            style:top={pct(rect.y)}
            style:height={pct(rect.height)}
            style:left={pct(rect.x + rect.width)}
          ></div>

          <!-- Interactive crop box -->
          <div
            class="absolute border-2 border-primary touch-none cursor-move"
            style:left={pct(rect.x)}
            style:top={pct(rect.y)}
            style:width={pct(rect.width)}
            style:height={pct(rect.height)}
            role="presentation"
            onpointerdown={(e) => startDrag(e, "move")}
            onpointermove={moveDrag}
            onpointerup={endDrag}
            onpointercancel={endDrag}
          >
            <!-- Subtle rule-of-thirds guides -->
            <div class="absolute inset-y-0 left-1/3 w-px bg-white/35 pointer-events-none"></div>
            <div class="absolute inset-y-0 left-2/3 w-px bg-white/35 pointer-events-none"></div>
            <div class="absolute inset-x-0 top-1/3 h-px bg-white/35 pointer-events-none"></div>
            <div class="absolute inset-x-0 top-2/3 h-px bg-white/35 pointer-events-none"></div>

            {#each CORNERS as c (c.mode)}
              <div
                class={["absolute w-6 h-6 grid place-items-center touch-none", c.cls, c.cursor]}
                role="presentation"
                onpointerdown={(e) => startDrag(e, c.mode)}
                onpointermove={moveDrag}
                onpointerup={endDrag}
                onpointercancel={endDrag}
              >
                <span class="w-3.5 h-3.5 rounded-full bg-base-1 border-2 border-primary shadow"></span>
              </div>
            {/each}

            {#each EDGES as edge (edge.mode)}
              <div
                class={["absolute grid place-items-center touch-none", edge.cls, edge.cursor]}
                role="presentation"
                onpointerdown={(e) => startDrag(e, edge.mode)}
                onpointermove={moveDrag}
                onpointerup={endDrag}
                onpointercancel={endDrag}
              >
                <span class={["rounded-full bg-base-1 border border-primary shadow", edge.bar]}></span>
              </div>
            {/each}
          </div>
        </div>
      </div>

      <div class="flex flex-row items-center gap-2">
        <button
          type="button"
          class="h-11 px-3 flex flex-row items-center gap-2 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none"
          disabled={full}
          onclick={reset}
        >
          <IconRotate size={18} /> Reset
        </button>
        <div class="flex-1"></div>
        <button
          type="button"
          class="h-11 px-4 rounded-xl text-content-2 hover:bg-overlay/30 active:scale-95 transition-all"
          onclick={() => cropDialog.close()}
        >
          Cancel
        </button>
        <button
          type="button"
          class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-success text-success hover:bg-success hover:text-success-content font-semibold active:scale-95 transition-all"
          onclick={apply}
        >
          <IconCheck size={20} /> Apply
        </button>
      </div>
    </div>
  {/if}
</Overlay>
