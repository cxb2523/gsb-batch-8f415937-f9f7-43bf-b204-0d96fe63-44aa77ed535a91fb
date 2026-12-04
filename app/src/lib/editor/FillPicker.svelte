<script lang="ts">
  import { IconBucketOff, IconDropletHalf2, IconPalette } from "@tabler/icons-svelte";
  import Slider from "#lib/components/Slider.svelte";
  import { TINT_OPACITY, type FillMode, type ShapeFill } from "./fills";

  /*
   * How a closed shape is filled: none, a light tint of its ink, or a
   * custom colour (from the palette) and opacity. Used by the shape options
   * (what new shapes get) and the lasso menu (filling the selection).
   */
  let {
    value,
    palette,
    ink,
    onchange,
    oncommit,
  }: {
    value: ShapeFill;
    /** The swatches to pick a custom fill from. */
    palette: string[];
    /** The ink colour, shown for the tint. */
    ink: string;
    onchange: (f: ShapeFill) => void;
    /** A change that is done (a tap, or the end of an opacity drag). */
    oncommit?: (f: ShapeFill) => void;
  } = $props();

  const MODES: { mode: FillMode; label: string; icon: typeof IconBucketOff }[] = [
    { mode: "none", label: "No fill", icon: IconBucketOff },
    { mode: "tint", label: "Tint", icon: IconDropletHalf2 },
    { mode: "custom", label: "Colour", icon: IconPalette },
  ];

  function set(f: ShapeFill) {
    onchange(f);
    oncommit?.(f);
  }

  const swatch = "w-10 h-10 shrink-0 grid place-items-center rounded-xl hover:bg-overlay/30 active:scale-90 transition-all";
</script>

<div class="flex flex-col gap-2">
  <div class="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Fill">
    {#each MODES as m (m.mode)}
      {@const active = value.mode === m.mode}
      <button
        class={[
          "h-14 flex flex-col items-center justify-center gap-0.5 rounded-xl text-xs active:scale-95 transition-all",
          active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
        ]}
        role="radio"
        aria-checked={active}
        onclick={() => set({ ...value, mode: m.mode })}
      >
        {#if m.mode === "tint"}
          <span
            class="w-5 h-5 rounded-md border-2"
            style:border-color={ink}
            style:background-color="color-mix(in srgb, {ink} {TINT_OPACITY * 100}%, transparent)"
          ></span>
        {:else}
          <m.icon size={20} />
        {/if}
        <span>{m.label}</span>
      </button>
    {/each}
  </div>
  {#if value.mode === "custom"}
    <div class="flex flex-row flex-wrap gap-1">
      {#each palette as c, i (i)}
        {@const active = c === value.color}
        <button class={swatch} onclick={() => set({ ...value, color: c })} aria-label="Fill {c}" aria-pressed={active} title={c}>
          <span
            class={[
              "rounded-md transition-all border border-content-1/30",
              active ? "w-7 h-7 ring-2 ring-primary ring-offset-2 ring-offset-base-1" : "w-6 h-6",
            ]}
            style:background-color={c}
          ></span>
        </button>
      {/each}
    </div>
    <div class="flex flex-row justify-between text-sm text-content-2">
      <span>Opacity</span>
      <span class="tabular-nums">{Math.round(value.opacity * 100)} %</span>
    </div>
    <Slider
      label="Fill opacity"
      min={5}
      max={100}
      step={5}
      value={Math.round(value.opacity * 100)}
      track="linear-gradient(to right, transparent, {value.color})"
      thumb={value.color}
      onchange={(v) => onchange({ ...value, opacity: v / 100 })}
      oncommit={(v) => oncommit?.({ ...value, opacity: v / 100 })}
    />
  {/if}
</div>
