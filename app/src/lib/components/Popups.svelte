<script lang="ts">
  import { popupManager, type PopupType } from "#lib/state/popupManager.svelte.ts";
  import {
    IconAlertCircle,
    IconAlertTriangle,
    IconCircleCheck,
    IconInfoCircle,
    IconX,
  } from "@tabler/icons-svelte";
  import { expoInOut } from "svelte/easing";
  import { fly } from "svelte/transition";

  let currentPopup = $derived(popupManager.currentPopup);
  // The toast leaving still renders during its outro, after `currentPopup`
  // has moved on (or become undefined), so the markup reads this instead.
  let last: NonNullable<typeof currentPopup> | undefined;
  const popup = $derived.by(() => (last = currentPopup ?? last));

  const ACCENT: Record<PopupType, string> = {
    destructive: "border-l-destructive",
    warning: "border-l-warning",
    success: "border-l-success",
    info: "border-l-info",
  };

  const ICON_BOX: Record<PopupType, string> = {
    destructive: "bg-destructive/15 text-destructive",
    warning: "bg-warning/15 text-warning",
    success: "bg-success/15 text-success",
    info: "bg-info/15 text-info",
  };
</script>

<div class="pointer-events-none top-4 left-4 absolute z-70">
  {#if currentPopup && popup}
    {#key popup.id}
      <div
        data-ui="true"
        role={popup.type === "destructive" ? "alert" : "status"}
        in:fly={{ y: 16, duration: 240, easing: expoInOut, opacity: 0 }}
        out:fly={{ y: -16, duration: 200, easing: expoInOut, opacity: 0 }}
        onmouseenter={() => popupManager.pause()}
        onmouseleave={() => popupManager.resume()}
        class={[
          "pointer-events-auto w-max max-w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-base-1/95 backdrop-blur-md shadow-lg border border-content-1/10 border-l-4 flex items-start gap-2.5 p-2.5 text-content-1",
          ACCENT[popup.type],
        ]}
      >
        <button
          type="button"
          class="flex-1 min-w-0 flex items-start gap-2.5 text-left rounded-xl p-0.5 hover:bg-overlay/20 transition-colors cursor-pointer"
          title="Open notifications"
          onclick={() => popupManager.openCenter(popup.id)}
        >
          <span
            class={[
              "w-8 h-8 shrink-0 rounded-lg grid place-items-center mt-0.5",
              ICON_BOX[popup.type],
            ]}
          >
            {#if popup.type === "destructive"}
              <IconAlertCircle size={18} />
            {:else if popup.type === "warning"}
              <IconAlertTriangle size={18} />
            {:else if popup.type === "success"}
              <IconCircleCheck size={18} />
            {:else}
              <IconInfoCircle size={18} />
            {/if}
          </span>
          <span class="flex-1 min-w-0 flex flex-col gap-0.5 py-0.5">
            {#if popup.title}
              <span class="text-sm font-semibold leading-snug text-content-1 truncate">
                {popup.title}
              </span>
            {/if}
            <span class="text-sm leading-snug text-content-2 line-clamp-3 break-words">
              {popup.message}
            </span>
          </span>
        </button>

        <div class="flex items-center gap-1 shrink-0 pt-0.5">
          {#if popup.action}
            {@const action = popup.action}
            <button
              type="button"
              class="h-8 px-2.5 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 text-xs font-semibold active:scale-95 transition-all cursor-pointer"
              onclick={async (e) => {
                e.stopPropagation();
                // `action` is reactive: read it before `remove()` moves on to the next toast.
                const run = action.onClick;
                popupManager.remove();
                await run();
              }}
            >
              {action.label}
            </button>
          {/if}
          <button
            type="button"
            class="w-8 h-8 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all cursor-pointer"
            aria-label="Dismiss notification"
            title="Dismiss"
            onclick={(e) => {
              e.stopPropagation();
              popupManager.remove();
            }}
          >
            <IconX size={16} />
          </button>
        </div>
      </div>
    {/key}
  {/if}
</div>
