<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { lassoManager } from "./state/lassoManager.svelte";

  let {
    visible,
    x,
    y,
  }: {
    visible: boolean;
    x: number;
    y: number;
  } = $props();

  const tool = $derived(canvasManager.effectiveTool);

  /** Diameter on screen, matching what the tool will actually touch. */
  let cursorWidth = $derived.by(() => {
    switch (tool) {
      case "eraser":
        return Math.max(8, canvasManager.eraserRadius * 2 * contentManager.zoom);
      case "pen":
      case "highlighter":
      case "shape":
        return Math.max(4, canvasManager.thickness * contentManager.zoom);
      default:
        return 8;
    }
  });

  const shown = $derived(
    visible &&
      tool !== "text" &&
      !(tool === "lasso" && !lassoManager.isSelecting),
  );

  const fill = $derived.by(() => {
    if (tool === "pen" || tool === "highlighter" || tool === "shape") {
      return canvasManager.inkShown(canvasManager.inkColor);
    }
    if (tool === "lasso") return "#99ccff";
    if (tool === "laser") return "var(--destructive)";
    return "";
  });

  const fillOpacity = $derived(tool === "laser" ? 0.9 : tool === "highlighter" ? 0.55 : 0.75);
</script>

{#if shown}
  <div
    class={[
      "rounded-full aspect-square absolute z-30 pointer-events-none",
      tool === "eraser"
        ? "border-2 border-destructive bg-white/40 shadow-[0_0_0_1px_rgba(255,255,255,0.85),0_0_0_2px_rgba(0,0,0,0.45)]"
        : "shadow-[0_0_0_1px_rgba(255,255,255,0.9),0_0_0_2px_rgba(0,0,0,0.6)]",
    ]}
    style="width: {cursorWidth}px; top: {y - cursorWidth / 2}px; left: {x - cursorWidth / 2}px;"
  >
    {#if fill}
      <span
        class="block w-full h-full rounded-full"
        style="background-color: {fill}; opacity: {fillOpacity};"
      ></span>
    {/if}
  </div>
{/if}
