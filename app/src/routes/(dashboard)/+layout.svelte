<script lang="ts">
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { loadNotebooks } from "#lib/state/fsStore.svelte.ts";
  import { sidebarItems, type SidebarItem } from "#lib/slots/slots.svelte.ts";
  import { onMount } from "svelte";
  import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand } from "@tabler/icons-svelte";
  import logo from "#lib/components/notes_static.svg?raw";

  let { children } = $props();

  // Index once for every dashboard page, so the Problems badge shows anywhere.
  onMount(() => {
    loadNotebooks();
  });
</script>

{#snippet entry(item: SidebarItem)}
  {#if item.visible?.() ?? true}
    {@const badge = item.badge?.()}
    {@const collapsed = settingsStore.store.sidebar_collapsed}
    <button
      class={["relative flex flex-row gap-2 items-center", item.alert && "text-destructive"]}
      onclick={() => item.run()}
      title={item.title ?? item.label}
      aria-label={collapsed ? item.label : undefined}
    >
      <item.icon />
      {#if !collapsed}
        <p>{item.label}</p>
      {/if}
      {#if badge}
        <span
          class={[
            "min-w-5 h-5 px-1 rounded-full text-xs font-bold grid place-items-center tabular-nums",
            collapsed && "absolute -top-2 -right-2",
            badge.tone === "destructive"
              ? "bg-destructive text-destructive-content"
              : "bg-warning text-warning-content",
          ]}
        >
          {badge.count > 9 ? "9+" : badge.count}
        </span>
      {/if}
    </button>
  {/if}
{/snippet}

<div class="flex flex-row w-full h-full bg-base-1">
  <div class="bg-base-2 flex flex-col gap-8 p-4">
    <div class="h-10">
      {#key settingsStore.store.sidebar_collapsed}
        <div
          class={[
            "font-display text-2xl font-black",
            { "w-6 h-6": settingsStore.store.sidebar_collapsed },
          ]}
        >
          {#if settingsStore.store.sidebar_collapsed}
            {@html logo}
          {:else}
            RedNotes Plus
          {/if}
        </div>
      {/key}
    </div>
    <div class="flex flex-col gap-4 h-full">
      {#each sidebarItems.items.filter((i) => !i.bottom) as item (item.id)}
        {@render entry(item)}
      {/each}
      <div class="mt-auto flex flex-col gap-4">
        {#each sidebarItems.items.filter((i) => i.bottom) as item (item.id)}
          {@render entry(item)}
        {/each}
      </div>
      <button
        class="flex flex-row gap-2 items-center text-content-3 hover:text-content-1 transition-all"
        onclick={() =>
          updateSettings({ sidebar_collapsed: !settingsStore.store.sidebar_collapsed })}
        aria-label={settingsStore.store.sidebar_collapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        {#if settingsStore.store.sidebar_collapsed}
          <IconLayoutSidebarLeftExpand />
        {:else}
          <IconLayoutSidebarLeftCollapse />
          <p>Collapse</p>
        {/if}
      </button>
    </div>
  </div>
  <div class="flex-1 p-4 overflow-y-auto h-full">
    {@render children()}
  </div>
</div>
