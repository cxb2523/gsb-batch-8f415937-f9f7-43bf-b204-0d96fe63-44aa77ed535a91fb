<script lang="ts">
  import { IconPencil } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { PRESSURE_THINNING, pressurePreview } from "#lib/editor/pressure.ts";
  import { inputToPath } from "#lib/editor/svg.ts";
  import type { BarrelButton, PenPressure } from "#lib/tauri/bindings.ts";

  const PRESSURE_OPTIONS: { id: PenPressure; label: string }[] = [
    { id: "off", label: "Off" },
    { id: "light", label: "Light" },
    { id: "strong", label: "Strong" },
  ];
  const BARREL_OPTIONS: { id: BarrelButton; label: string; hint: string }[] = [
    { id: "lasso", label: "Lasso", hint: "Switches to the lasso, which stays until nothing is selected." },
    { id: "eraser", label: "Eraser while held", hint: "Erases while you hold it; lifting the pen brings your tool back." },
    {
      id: "highlighter",
      label: "Highlighter while held",
      hint: "Highlights with the highlighter's colour and width while you hold it.",
    },
  ];
  const PREVIEW_W = 240;
  const PREVIEW_H = 48;
  const previewPoints = pressurePreview(PREVIEW_W, PREVIEW_H);
</script>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconPencil /> Pen and touch
  </h3>
  <div class="flex gap-4 flex-col">
    <Switch
      id="stylus-tool-switch"
      label="Stylus tool switching"
      description="The eraser end of your stylus erases while it touches the page, and the side button does what you choose below. The tip always uses the tool chosen in the toolbar. Turn this off if your stylus has no such buttons, or if it switches unintentionally."
      checked={!settingsStore.store.disable_tool_switch}
      onChange={(v) => updateSettings({ disable_tool_switch: !v })}
    />
    <div
      class={[
        "flex flex-col gap-2 pl-14 transition-opacity",
        settingsStore.store.disable_tool_switch && "opacity-40 pointer-events-none",
      ]}
    >
      <span class="text-sm text-content-2">Side button</span>
      <div class="flex flex-row flex-wrap gap-1 p-1 rounded-xl bg-base-3 w-fit" role="radiogroup" aria-label="Side button">
        {#each BARREL_OPTIONS as o (o.id)}
          {@const active = settingsStore.store.barrel_button === o.id}
          <button
            class={[
              "px-4 h-10 rounded-lg font-semibold transition-all active:scale-95",
              active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
            ]}
            role="radio"
            aria-checked={active}
            title={o.hint}
            onclick={() => updateSettings({ barrel_button: o.id })}
          >
            {o.label}
          </button>
        {/each}
      </div>
      <span class="text-sm text-content-3">
        {BARREL_OPTIONS.find((o) => o.id === settingsStore.store.barrel_button)?.hint}
      </span>
    </div>
    <div class="flex flex-col gap-2">
      <div class="flex flex-col">
        <span class="font-semibold">Pen pressure</span>
        <span class="text-sm text-content-2">
          How much pressing harder widens the pen's line. Applies to new strokes; what you have
          written keeps its look. The highlighter always draws an even line.
        </span>
      </div>
      <div class="flex flex-row flex-wrap items-center gap-3">
        <div class="flex flex-row gap-1 p-1 rounded-xl bg-base-3" role="radiogroup" aria-label="Pen pressure">
          {#each PRESSURE_OPTIONS as o (o.id)}
            {@const active = settingsStore.store.pen_pressure === o.id}
            <button
              class={[
                "px-4 h-10 rounded-lg font-semibold transition-all active:scale-95",
                active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
              ]}
              role="radio"
              aria-checked={active}
              onclick={() => updateSettings({ pen_pressure: o.id })}
            >
              {o.label}
            </button>
          {/each}
        </div>
        <svg
          viewBox="0 0 {PREVIEW_W} {PREVIEW_H}"
          class="h-12 w-60 rounded-lg bg-content-1 text-base-3"
          aria-label="Preview: a line drawn light, then firm, then light"
          role="img"
        >
          <path
            d={inputToPath(previewPoints, 6, false, PRESSURE_THINNING[settingsStore.store.pen_pressure])}
            fill="currentColor"
          />
        </svg>
      </div>
    </div>
    <Switch
      id="touch-draw"
      label="Draw with a finger"
      description="One finger draws, erases or selects with the current tool, as the pen does; two fingers move and zoom the page. For touch screens without a stylus. Also the hand button in the toolbar."
      checked={settingsStore.store.touch_draw}
      onChange={(v) => updateSettings({ touch_draw: v })}
    />
    <Switch
      id="shift-swaps-scroll-axes"
      label="Shift swaps scroll axes"
      description="Hold Shift while scrolling to move the canvas sideways instead of up and down, and vice versa. Turn this off if your system already swaps the axes itself — otherwise the two cancel each other out."
      checked={settingsStore.store.shift_swaps_scroll_axes}
      onChange={(v) => updateSettings({ shift_swaps_scroll_axes: v })}
    />
  </div>
</div>
