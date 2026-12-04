<script lang="ts">
  import { IconDeviceFloppy } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";

  const RETENTION_OPTIONS: { days: number; label: string }[] = [
    { days: 7, label: "7 days" },
    { days: 30, label: "30 days" },
    { days: 90, label: "90 days" },
    { days: 365, label: "1 year" },
    { days: 0, label: "Forever" },
  ];
</script>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconDeviceFloppy /> Saving
  </h3>
  <div class="flex gap-4 flex-col">
    <Switch
      id="autosave"
      label="Save automatically"
      description="Saves open notes a moment after you stop writing. New notes are saved into your notebooks folder. Turn this off to save only with Ctrl+S or the save button on the tab."
      checked={settingsStore.store.autosave}
      onChange={(v) => updateSettings({ autosave: v })}
    />
    <Switch
      id="prompt-save-external"
      label="Offer to save external notebooks to the library"
      description="When you open a .rnpf file from outside your library (e.g. Downloads, drag and drop, or Open with), open the “Save to library…” dialog right away. Off: show a banner in the editor instead."
      checked={settingsStore.store.prompt_save_external}
      onChange={(v) => updateSettings({ prompt_save_external: v })}
    />
    <Switch
      id="version-history"
      label="Keep earlier versions"
      description="Saves periodic backups of a note before overwriting it, so you can restore an earlier copy from Version history."
      checked={settingsStore.store.version_history}
      onChange={(v) => updateSettings({ version_history: v })}
    />
    <div
      class={[
        "flex flex-col gap-2 pl-1 transition-opacity",
        !settingsStore.store.version_history && "opacity-45 pointer-events-none",
      ]}
    >
      <span class="text-sm font-semibold text-content-2">Keep versions for</span>
      <div class="flex flex-row flex-wrap gap-2" role="radiogroup" aria-label="Keep versions for">
        {#each RETENTION_OPTIONS as opt (opt.days)}
          {@const active = settingsStore.store.version_history_days === opt.days}
          <button
            type="button"
            role="radio"
            aria-checked={active}
            class={[
              "h-9 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all cursor-pointer",
              active
                ? "bg-primary text-base-1"
                : "bg-base-1 text-content-2 hover:bg-overlay/30 hover:text-content-1",
            ]}
            onclick={() => updateSettings({ version_history_days: opt.days })}
          >
            {opt.label}
          </button>
        {/each}
      </div>
      <p class="text-xs text-content-3">
        Thinned to hourly after an hour and daily after a day, within a per-note size budget.
      </p>
    </div>
  </div>
</div>
