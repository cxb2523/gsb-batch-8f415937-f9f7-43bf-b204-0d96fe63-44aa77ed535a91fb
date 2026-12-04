<script lang="ts">
  import type { Snippet } from "svelte";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { SETTINGS_CATEGORIES } from "#lib/library/settingsCategories.ts";

  let { children }: { children: Snippet } = $props();
</script>

<div class="flex flex-row gap-6 items-start">
  <nav class="flex flex-col gap-1 w-56 shrink-0 sticky top-0" aria-label="Settings categories">
    <h2 class="text-2xl font-semibold px-3 pb-2">Settings</h2>
    {#each SETTINGS_CATEGORIES as c (c.route)}
      {@const active = page.route.id === c.route}
      <a
        href={resolve(c.route)}
        class={[
          "flex flex-row gap-3 items-center px-3 h-11 rounded-lg font-semibold transition-all active:scale-95",
          active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
        ]}
        aria-current={active ? "page" : undefined}
      >
        <c.icon size={20} />
        {c.label}
      </a>
    {/each}
  </nav>
  <div class="flex-1 min-w-0 flex flex-col gap-8">
    {@render children()}
  </div>
</div>
