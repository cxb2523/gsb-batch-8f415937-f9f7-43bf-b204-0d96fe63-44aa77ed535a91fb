<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { rulerDegrees } from "./ruler";
  import { UNITS_PER_INCH } from "./pageFormats";
  import { rulerManager } from "./state/rulerManager.svelte";

  /** Page units per millimetre. */
  const MM = UNITS_PER_INCH / 25.4;

  const zoom = $derived(contentManager.zoom);
  const hw = $derived(rulerManager.halfWidth);
  const hl = $derived(rulerManager.halfLength);
  /**
   * What the labels count: centimetres, or on grid paper (the `ruler_grid`
   * setting) grid boxes, so the ruler matches the paper it lies on.
   */
  const grid = $derived(rulerManager.grid);
  const unit = $derived(grid ?? 10 * MM);
  /** Finest tick that stays at least 4 px apart on screen. */
  const step = $derived.by(() => {
    const steps = grid ? [grid / 2, grid, 5 * grid] : [MM, 5 * MM, 10 * MM];
    return steps.find((s) => s * zoom >= 4) ?? steps[steps.length - 1];
  });
  /** Units between labels: at least 28 px apart. */
  const labelEvery = $derived([1, 2, 5, 10, 50].find((k) => k * unit * zoom >= 28) ?? 100);

  // Ticks on both long edges, 0 at the centre: longest at each unit, middling
  // at half a centimetre (in millimetres), short otherwise.
  const ticks = $derived.by(() => {
    const n = Math.floor(hl / step);
    const on = (x: number, every: number) => Math.abs(x / every - Math.round(x / every)) < 1e-6;
    let d = "";
    for (let i = -n; i <= n; i++) {
      const x = i * step;
      const len = (on(x, unit) ? 16 : !grid && on(x, 5 * MM) ? 10 : 6) / zoom;
      d += `M${x} ${-hw}v${len}M${x} ${hw}v${-len}`;
    }
    return d;
  });

  const labels = $derived.by(() => {
    const n = Math.floor(hl / (labelEvery * unit));
    return Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * labelEvery);
  });
</script>

{#if rulerManager.visible}
  {@const p = rulerManager.pose}
  <g transform="translate({p.center.x} {p.center.y}) rotate({(p.angle * 180) / Math.PI})">
    <rect
      x={-hl}
      y={-hw}
      width={2 * hl}
      height={2 * hw}
      class="fill-base-3/60 stroke-content-2"
      stroke-width="1"
      vector-effect="non-scaling-stroke"
    />
    <path d={ticks} class="stroke-content-1" stroke-width="1" vector-effect="non-scaling-stroke" />
    <g class="fill-content-1" font-size={10 / zoom} text-anchor="middle">
      {#each labels as k (k)}
        {#if k !== 0}
          <text x={k * unit} y={-hw + 27 / zoom}>{Math.abs(k)}</text>
        {/if}
      {/each}
    </g>
    <text
      class="fill-primary font-semibold"
      font-size={13 / zoom}
      text-anchor="middle"
      dominant-baseline="central"
    >
      {rulerDegrees(p.angle)}°
    </text>
  </g>
{/if}
