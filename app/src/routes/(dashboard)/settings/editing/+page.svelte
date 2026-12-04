<script lang="ts">
  import { IconPointer } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
</script>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconPointer /> Editing
  </h3>
  <div class="flex gap-4 flex-col">
    <Switch
      id="transform-anywhere"
      label="Move selections from anywhere"
      description="With something selected, drag anywhere on the page to move it, and use two fingers to scale and rotate it instead of the view. A tap outside the selection still deselects. Text and images stay upright when rotated."
      checked={settingsStore.store.transform_anywhere}
      onChange={(v) => updateSettings({ transform_anywhere: v })}
    />
    <Switch
      id="shape-snap"
      label="Hold to draw shapes"
      description="Draw a line, rectangle, triangle, circle or ellipse and keep the pen still at the end: it turns into a clean shape. A line's end then follows the pen until you lift it. Small strokes, like handwriting, never change."
      checked={settingsStore.store.shape_snap}
      onChange={(v) => updateSettings({ shape_snap: v })}
    />
    <Switch
      id="ruler-grid"
      label="Ruler follows the grid"
      description="On grid and dot paper, the ruler counts grid boxes instead of centimetres and snaps onto the grid lines when level or upright, so lines drawn along it lie on the grid. On other paper it measures in centimetres."
      checked={settingsStore.store.ruler_grid}
      onChange={(v) => updateSettings({ ruler_grid: v })}
    />
    <Switch
      id="attachments-own-layer"
      label="Put attachments on their own layer"
      description="Inserted images and PDF pages placed onto a page go onto a dedicated &quot;Attachments&quot; layer below the Background pattern layer instead of the active layer, so ruling can sit above them and ink stays separate."
      checked={settingsStore.store.attachments_own_layer}
      onChange={(v) => updateSettings({ attachments_own_layer: v })}
    />
  </div>
</div>
