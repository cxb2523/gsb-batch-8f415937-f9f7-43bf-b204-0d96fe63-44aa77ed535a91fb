<script lang="ts">
  import { IconAppWindow, IconInfoCircle } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { titleBar } from "#lib/state/titleBar.svelte.ts";
</script>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconAppWindow /> Window
  </h3>
  <div class="flex gap-4 flex-col">
    <Switch
      id="system-title-bar"
      label="Use the system title bar"
      description="Show your operating system's title bar above the tabs instead of putting the window buttons into the tab bar. Useful with tiling window managers, or if moving and resizing the window misbehaves."
      checked={settingsStore.store.system_title_bar}
      onChange={(v) => updateSettings({ system_title_bar: v })}
    />
    {#if titleBar.needsRestart}
      <p class="flex flex-row gap-2 items-center text-sm text-content-2 rounded-lg bg-primary/10 border border-primary/30 px-3 py-2">
        <IconInfoCircle size={18} class="shrink-0 text-primary" />
        Restart RedNotes Plus to apply this. On Linux the title bar can only be chosen when the window opens.
      </p>
    {/if}
  </div>
</div>
