<script lang="ts">
  import EditorBar from "#lib/components/EditorBar.svelte";
  import ErrorPanel from "#lib/components/ErrorPanel.svelte";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { libraryDialog } from "#lib/library/actions.svelte.ts";
  import { IconBooks, IconX } from "@tabler/icons-svelte";

  const { children } = $props();
  const tab = $derived(tabManager.tab);
</script>

<div class="flex flex-row h-full relative">
  <div class="flex-1 h-full relative flex flex-col">
    <!--
      A note opened from outside the library is not on Home or in search:
      offer to save it there. Above the canvas, not over it, and it can be
      closed for this tab.
    -->
    {#if tab?.external && !tab.externalDismissed}
      <div class="shrink-0 flex flex-row items-center gap-3 px-3 py-1.5 bg-info/15 border-b border-info/30 text-sm">
        <IconBooks size={18} class="text-info shrink-0" />
        <span class="flex-1 min-w-0 truncate">
          {#if tab.unfiled}
            This notebook was opened from another file and is not saved yet.
          {:else}
            This notebook is a file outside your library: it is not on Home or in search.
          {/if}
        </span>
        <button
          class="h-8 px-3 rounded-lg font-semibold text-info hover:bg-info/20 active:scale-95 transition-all shrink-0"
          onclick={() => {
            if (tab) libraryDialog.current = { kind: "saveToLibrary", tab };
          }}
        >
          Save to library…
        </button>
        <button
          class="w-8 h-8 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 shrink-0"
          aria-label="Close"
          title="Close"
          onclick={() => tab && (tab.externalDismissed = true)}
        >
          <IconX size={16} />
        </button>
      </div>
    {/if}
    <div class="flex-1 min-h-0 relative">
    <!-- A crash shows what happened instead of silently leaving the editor. -->
    <svelte:boundary onerror={(e) => console.error(e)}>
      {@render children()}
      {#snippet failed(error, reset)}
        <ErrorPanel {error} {reset} where="the editor" />
      {/snippet}
    </svelte:boundary>
    </div>
  </div>
  <EditorBar />
</div>
