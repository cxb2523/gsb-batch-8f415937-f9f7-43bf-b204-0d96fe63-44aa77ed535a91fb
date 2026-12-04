<script lang="ts">
  import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";

  /** A three-quarter circle with an arrowhead, radius `r` around (cx, cy). */
  function rotateGlyph(cx: number, cy: number, r: number): string {
    const end = { x: cx + r, y: cy };
    const a = r * 0.6;
    return (
      `M ${cx} ${cy - r} A ${r} ${r} 0 1 0 ${end.x} ${end.y}` +
      ` M ${end.x - a} ${end.y - a * 0.2} L ${end.x} ${end.y} L ${end.x + a * 0.4} ${end.y - a}`
    );
  }
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { fade } from "svelte/transition";
  import { canvasManager } from "./state/canvasManager.svelte";
</script>

{#if lassoManager.selection}
  {@const s = lassoManager.scaling}
  {@const g = lassoManager.gesture}
  {@const b = lassoManager.boundingBox}
  {@const frame =
    s && b
      ? {
          x: s.anchor.x + (b.x - s.anchor.x) * s.sx,
          y: s.anchor.y + (b.y - s.anchor.y) * s.sy,
          width: b.width * s.sx,
          height: b.height * s.sy,
        }
      : b}
  {@const strokeScale = contentManager.zoom * (g?.scale ?? 1)}
  <!-- The selected blocks are drawn on the selection canvas; this is only the
       frame, moved, scaled or rotated with it while a gesture previews. -->
  <g
    transform={g
      ? `translate(${g.to.x} ${g.to.y}) rotate(${(g.angle * 180) / Math.PI}) scale(${g.scale}) translate(${-g.from.x} ${-g.from.y})`
      : s
        ? undefined
        : `translate(${lassoManager.dragOffsetX}, ${lassoManager.dragOffsetY})`}
  >
    <rect
      transition:fade={{ duration: 100 }}
      x={frame?.x}
      y={frame?.y}
      width={frame?.width}
      height={frame?.height}
      fill="transparent"
      stroke="var(--primary)"
      stroke-dasharray={`${5 / strokeScale}`}
      stroke-width={2 / strokeScale}
      class="cursor-move"
    />
  </g>
  <!-- Scale handles (see lassoManager.scaling): squares on the corners scale
       proportionally, bars on the edges stretch one way. Hidden during a
       gesture; the hit area is larger than what is drawn. -->
  {#if !s && !g && !lassoManager.isDraggingSelection}
    {@const size = 10 / contentManager.zoom}
    {@const long = 16 / contentManager.zoom}
    {@const short = 7 / contentManager.zoom}
    {@const r = lassoManager.rotateHandle}
    {#if r}
      <!-- Rotate handle (see lassoManager.rotating): a knob on a stem below the frame. -->
      <line
        x1={r.x}
        y1={r.y - (lassoManager.rotateOffsetPx - 8) / contentManager.zoom}
        x2={r.x}
        y2={r.y - 8 / contentManager.zoom}
        stroke="var(--primary)"
        stroke-width={2 / contentManager.zoom}
      />
      <circle
        cx={r.x}
        cy={r.y}
        r={8 / contentManager.zoom}
        fill="var(--base-1)"
        stroke="var(--primary)"
        stroke-width={2 / contentManager.zoom}
      />
      <path
        d={rotateGlyph(r.x, r.y, 4 / contentManager.zoom)}
        fill="none"
        stroke="var(--primary)"
        stroke-width={1.5 / contentManager.zoom}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    {/if}
    {#each lassoManager.handles as h, i (i)}
      {@const w = h.axis === "both" ? size : h.axis === "y" ? long : short}
      {@const hgt = h.axis === "both" ? size : h.axis === "y" ? short : long}
      {#if h.at.x !== h.edge.x || h.at.y !== h.edge.y}
        <!-- An edge handle moved outside a small frame, on a stem to its edge. -->
        <line
          x1={h.edge.x}
          y1={h.edge.y}
          x2={h.at.x}
          y2={h.at.y}
          stroke="var(--primary)"
          stroke-width={2 / contentManager.zoom}
        />
      {/if}
      <rect
        x={h.at.x - w / 2}
        y={h.at.y - hgt / 2}
        width={w}
        height={hgt}
        rx={(h.axis === "both" ? 2 : 3.5) / contentManager.zoom}
        fill="var(--base-1)"
        stroke="var(--primary)"
        stroke-width={2 / contentManager.zoom}
      />
    {/each}
  {/if}
{/if}
{#if canvasManager.tool === "lasso" && lassoManager.points.length > 0 && lassoManager.isSelecting}
  <path
    out:fade={{ duration: 100 }}
    d={"M " +
      lassoManager.points.map((p) => `${p.x},${p.y}`).join(" L ") +
      " Z"}
    fill="rgba(0, 120, 255, 0.1)"
    stroke="#0078FF"
    stroke-width={2 / contentManager.zoom}
    stroke-dasharray={`${5 / contentManager.zoom}, ${5 / contentManager.zoom}`}
  />
{/if}
