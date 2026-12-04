<script lang="ts">
  import { IconCopy, IconFileTime, IconRestore } from "@tabler/icons-svelte";
  import type { NoteVersion } from "#lib/tauri/bindings.ts";
  import {
    listVersions,
    openVersionCopy,
    restoreVersion,
    versionHistory,
    versionTime,
  } from "#lib/library/versions.svelte.ts";
  import Overlay from "./Overlay.svelte";

  /*
   * "Version history…": earlier saves of a notebook, newest first, each
   * with its first page. Open one as a separate notebook, or restore it
   * (asked once more first; what is replaced becomes a version itself).
   */
  const d = $derived(versionHistory.current);

  let versions = $state<NoteVersion[]>();
  /** The version whose restore is waiting for a second tap. */
  let confirming = $state<string>();
  let busy = $state(false);

  $effect(() => {
    const path = d?.path;
    versions = undefined;
    confirming = undefined;
    if (!path) return;
    let stale = false;
    listVersions(path).then((v) => {
      if (!stale) versions = v;
    });
    return () => {
      stale = true;
    };
  });

  const close = () => (versionHistory.current = undefined);

  function size(bytes: number) {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  async function run(action: () => Promise<boolean>) {
    if (busy) return;
    busy = true;
    try {
      if (await action()) close();
    } finally {
      busy = false;
    }
  }
</script>

<Overlay visible={!!d} closeCb={close} title="Version history" minHeight>
  {#if d}
    <div class="flex flex-col gap-4">
      <p class="text-content-2">
        Earlier saves of <span class="font-semibold text-content-1">{d.title}</span>: one every
        10 minutes while you edit, then one per hour for a day and one per day for 30 days.
      </p>

      {#if !versions}
        <p class="text-content-3">Loading…</p>
      {:else if versions.length === 0}
        <div class="flex flex-col items-center gap-2 py-8 text-content-3">
          <IconFileTime size={40} />
          <p>No earlier versions yet. The first is kept once you have edited for a while.</p>
        </div>
      {:else}
        <ul class="flex flex-col gap-2">
          {#each versions as v (v.id)}
            <li class="flex flex-row gap-3 items-center p-2 rounded-xl bg-base-3">
              <div class="w-14 h-18 shrink-0 rounded-md bg-base-1 overflow-hidden flex items-center justify-center">
                {#if v.preview}
                  <img src={v.preview} alt="" class="w-full h-full object-contain" />
                {:else}
                  <IconFileTime class="text-content-3" />
                {/if}
              </div>
              <div class="flex-1 min-w-0">
                <p class="font-semibold">{versionTime(v.saved_at)}</p>
                <p class="text-sm text-content-3">{size(v.size)}</p>
              </div>
              {#if confirming === v.id}
                <div class="flex flex-col items-end gap-1">
                  <span class="text-sm text-content-2">Replace the notebook with this?</span>
                  <div class="flex flex-row gap-2">
                    <button
                      class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 active:scale-95 transition-all"
                      onclick={() => (confirming = undefined)}
                    >
                      Cancel
                    </button>
                    <button
                      class="h-10 px-3 flex flex-row gap-2 items-center rounded-xl border-2 border-warning text-warning hover:bg-warning hover:text-warning-content font-semibold active:scale-95 transition-all disabled:opacity-40"
                      disabled={busy}
                      onclick={() => run(() => restoreVersion(d.path, v.id))}
                    >
                      <IconRestore size={18} /> Restore
                    </button>
                  </div>
                </div>
              {:else}
                <button
                  class="h-10 px-3 flex flex-row gap-2 items-center rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all disabled:opacity-40"
                  disabled={busy}
                  title="Open this version as a separate notebook"
                  onclick={() => run(() => openVersionCopy(d.path, v.id))}
                >
                  <IconCopy size={18} /> Open copy
                </button>
                <button
                  class="h-10 px-3 flex flex-row gap-2 items-center rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all disabled:opacity-40"
                  disabled={busy}
                  onclick={() => (confirming = v.id)}
                >
                  <IconRestore size={18} /> Restore…
                </button>
              {/if}
            </li>
          {/each}
        </ul>
        <p class="text-sm text-content-3">
          Restoring keeps the notebook as it is now as a version too, so you can go back.
        </p>
      {/if}
    </div>
  {/if}
</Overlay>
