<script lang="ts">
  import { IconAlertTriangle, IconFolderOpen, IconPuzzle, IconRefresh } from "@tabler/icons-svelte";
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
  import { onMount } from "svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import { commands, events, type PluginInfo } from "#lib/tauri/bindings.ts";

  let plugins = $state<PluginInfo[]>([]);
  let safeMode = $state(false);
  let busy = $state<string | null>(null);

  async function refresh() {
    plugins = await commands.listPlugins();
  }

  onMount(() => {
    void refresh();
    void commands.safeMode().then((v) => (safeMode = v));
    // Another window may enable or disable one.
    const stop = events.pluginsChanged(getCurrentWebviewWindow()).listen(() => void refresh());
    return () => void stop.then((u) => u());
  });

  async function toggle(p: PluginInfo, on: boolean) {
    busy = p.id;
    try {
      // Enabling asks in a window of its own (plugins.rs); this page cannot answer for the user.
      if (on) await commands.enablePlugin(p.id);
      else await commands.disablePlugin(p.id);
    } finally {
      busy = null;
      await refresh();
    }
  }

  async function openFolder() {
    const dir = await commands.pluginsFolder();
    if (!dir) return;
    try {
      await revealItemInDir(dir);
    } catch (e) {
      popupManager.add({ type: "destructive", message: `Could not open the folder: ${e}` });
    }
  }

  const btn =
    "h-10 px-3 flex items-center gap-2 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all";
</script>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconPuzzle /> Plugins
  </h3>

  <div class="flex gap-3 p-3 rounded-xl bg-warning/15 text-sm">
    <IconAlertTriangle class="shrink-0 text-warning" />
    <p>
      A plugin runs inside RedNotes Plus with the same access as the app: it can read, change and
      delete your notebooks. Only enable plugins from people you trust. Plugins are always off until
      you turn them on here and confirm.
    </p>
  </div>

  {#if safeMode}
    <p class="text-sm text-content-2">
      Started in safe mode (<code>--safe-mode</code>): no plugins are loaded. Restart normally to load
      the enabled ones.
    </p>
  {/if}

  <div class="flex flex-row flex-wrap gap-2">
    <button class={btn} onclick={openFolder} title="Each plugin is a folder with a manifest.json">
      <IconFolderOpen size={18} /> Open plugins folder
    </button>
    <button class={btn} onclick={refresh} title="Look for added or changed plugins">
      <IconRefresh size={18} /> Refresh
    </button>
  </div>

  {#if plugins.length === 0}
    <p class="text-sm text-content-3">No plugins installed.</p>
  {:else}
    <div class="flex flex-col gap-4">
      {#each plugins as p (p.id)}
        <div class="flex flex-col gap-1">
          <Switch
            id={`plugin-${p.id}`}
            label={p.version ? `${p.name} ${p.version}` : p.name}
            description={[p.author && `By ${p.author}.`, p.description].filter(Boolean).join(" ")}
            checked={p.enabled}
            disabled={!!p.error || busy !== null}
            onChange={(on) => toggle(p, on)}
          />
          {#if p.error}
            <p class="text-sm text-destructive pl-1">{p.error}</p>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>
