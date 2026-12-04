<script lang="ts">
  import { IconX } from "@tabler/icons-svelte";
  import type { Snippet } from "svelte";
  import { linear } from "svelte/easing";
  import { fade } from "svelte/transition";

  const {
    closeCb,
    visible,
    children,
    title,
    minHeight,
  }: {
    closeCb: () => void;
    visible: boolean;
    children: Snippet<[]>;
    title: string;
    minHeight?: boolean;
  } = $props();
</script>

{#if visible}
  <div
    class="fixed inset-0 z-[55]"
    transition:fade={{ duration: 200, easing: linear }}
  >
    <div class="w-full h-full relative">
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="absolute inset-0 pointer-events-auto backdrop-blur-sm bg-base-3/65"
        onclick={closeCb}
      ></div>

      <div
        class="absolute inset-0 pointer-events-none grid place-items-center p-4"
      >
        <div
          class={[
            "pointer-events-auto w-3/4 max-h-[85vh] overflow-hidden rounded-xl bg-base-1 drop-shadow-lg flex flex-col border border-content-1/10",
            { "h-3/4": !minHeight },
          ]}
        >
          <div class="shrink-0 flex flex-row items-center gap-3 px-4 py-3 border-b border-content-1/10 bg-base-1">
            <h1 class="text-2xl sm:text-3xl font-display font-medium truncate">{title}</h1>
            <button
              class="ml-auto w-10 h-10 shrink-0 grid place-items-center rounded-xl text-content-2 hover:text-destructive hover:bg-overlay/30 active:scale-90 transition-all"
              onclick={() => {
                closeCb();
              }}
              aria-label="Close"
              title="Close (Esc)"
              tabindex="-1"
            >
              <IconX />
            </button>
          </div>
          <div class="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4">
            {@render children()}
          </div>
        </div>
      </div>
    </div>
  </div>
{/if}
