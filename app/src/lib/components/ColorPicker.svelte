<script lang="ts">
  import { clamp, hexToHsv, hsvToHex, normalizeHex } from "#lib/util/colors.ts";
  import Slider from "./Slider.svelte";

  let {
    value = $bindable("#000000"),
    compact = false,
  }: {
    /** The picked color as a `#rrggbb` hex string. Two-way bindable. */
    value: string;
    /** Only the saturation/brightness area and hue (for small popovers):
     *  the separate saturation and value sliders repeat what the area does. */
    compact?: boolean;
  } = $props();

  // Hue (0-360), saturation (0-1) and value (0-1) are the source of truth
  // inside the component. `value` is derived from them on every change.
  let h = $state(0);
  let s = $state(0);
  let v = $state(0);

  // Text mirrored into the hex input. Kept separate from `value` so a partial
  // or invalid entry (e.g. "#12") does not corrupt the picked color.
  let hexInput = $state("#000000");

  // The last hex we emitted ourselves. Lets us tell an external `value` change
  // apart from our own, so dragging a slider never clobbers h/s/v (important
  // for greyscale, where the hue would otherwise be lost on the round-trip).
  let lastHex = "";

  // Sync h/s/v from an externally-driven `value`.
  $effect(() => {
    const hex = value;
    if (hex === lastHex) return;

    const parsed = hexToHsv(hex);
    if (parsed) [h, s, v] = parsed;

    lastHex = normalizeHex(hex) ?? hex;
    hexInput = lastHex;
  });

  function commit() {
    const hex = hsvToHex([h, s, v]);
    lastHex = hex;
    hexInput = hex;
    value = hex;
  }

  function onHexInput(e: Event & { currentTarget: HTMLInputElement }) {
    hexInput = e.currentTarget.value;
    const normalized = normalizeHex(hexInput);
    if (!normalized) return;

    const parsed = hexToHsv(normalized);
    if (parsed) [h, s, v] = parsed;
    lastHex = normalized;
    value = normalized;
  }

  function onHexBlur() {
    hexInput = normalizeHex(hexInput) ?? lastHex;
  }

  // --- 2D saturation/value area -------------------------------------------
  let svArea = $state<HTMLDivElement>();
  let dragging = false;

  function pickSV(e: PointerEvent) {
    if (!svArea) return;
    const rect = svArea.getBoundingClientRect();
    s = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    v = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
    commit();
  }

  function onSvDown(e: PointerEvent) {
    dragging = true;
    svArea?.setPointerCapture(e.pointerId);
    pickSV(e);
  }

  function onSvMove(e: PointerEvent) {
    if (dragging) pickSV(e);
  }

  function onSvUp(e: PointerEvent) {
    dragging = false;
    svArea?.releasePointerCapture(e.pointerId);
  }

  // --- gradient backgrounds for the previews/tracks -----------------------
  const hueColor = $derived(hsvToHex([h, 1, 1]));
  const satTrack = $derived(
    `linear-gradient(to right, ${hsvToHex([h, 0, v || 1])}, ${hsvToHex([h, 1, v || 1])})`,
  );
  const valTrack = $derived(
    `linear-gradient(to right, ${hsvToHex([h, s, 0])}, ${hsvToHex([h, s, 1])})`,
  );
</script>

<div class={["flex w-full flex-col text-content-1", compact ? "gap-2" : "gap-3"]}>
  <!--
    Saturation / value gradient area. The gradient is clipped to the rounded
    box, the thumb is not, so it stays whole at the edges and corners.
  -->
  <div
    bind:this={svArea}
    class={["sv-area relative w-full rounded-xl", compact ? "h-32" : "h-40"]}
    onpointerdown={onSvDown}
    onpointermove={onSvMove}
    onpointerup={onSvUp}
    onpointercancel={onSvUp}
    role="slider"
    tabindex="0"
    aria-label="Saturation and brightness"
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow={Math.round(s * 100)}
    aria-valuetext={value}
  >
    <div
      class="absolute inset-0 rounded-xl border-2 border-base-3"
      style="background:
        linear-gradient(to top, #000, transparent),
        linear-gradient(to right, #fff, transparent),
        {hueColor};"
    ></div>
    <div
      class="sv-thumb"
      style="left: {s * 100}%; top: {(1 - v) * 100}%; background-color: {value};"
    ></div>
  </div>

  <div class="flex flex-col">
    <span class="text-sm text-content-2">Hue</span>
    <Slider
      label="Hue"
      min={0}
      max={360}
      value={h}
      track="linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)"
      thumb={hueColor}
      onchange={(x) => {
        h = x;
        commit();
      }}
    />
  </div>

  {#if !compact}
  <div class="flex flex-col">
    <span class="text-sm text-content-2">Saturation</span>
    <Slider
      label="Saturation"
      min={0}
      max={1}
      step={0.001}
      value={s}
      track={satTrack}
      thumb={value}
      onchange={(x) => {
        s = x;
        commit();
      }}
    />
  </div>

  <div class="flex flex-col">
    <span class="text-sm text-content-2">Value</span>
    <Slider
      label="Value"
      min={0}
      max={1}
      step={0.001}
      value={v}
      track={valTrack}
      thumb={value}
      onchange={(x) => {
        v = x;
        commit();
      }}
    />
  </div>
  {/if}

  <!-- Hex input with live preview swatch -->
  <div class="flex w-full flex-row items-center gap-2 rounded-xl bg-base-3 px-3 py-2">
    <div
      class="h-6 w-6 shrink-0 rounded-full border-2 border-content-3"
      style="background-color: {value};"
    ></div>
    <input
      type="text"
      class="w-full flex-1 select-text uppercase focus:outline-none"
      value={hexInput}
      oninput={onHexInput}
      onblur={onHexBlur}
      spellcheck="false"
      autocomplete="off"
      aria-label="Hex color value"
    />
  </div>
</div>
