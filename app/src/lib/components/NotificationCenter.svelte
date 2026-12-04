<script lang="ts">
  import { popupManager, type Popup, type PopupType } from "#lib/state/popupManager.svelte.ts";
  import { commands } from "#lib/tauri/bindings.ts";
  import {
    IconAlertCircle,
    IconAlertTriangle,
    IconBell,
    IconCheck,
    IconCircleCheck,
    IconCopy,
    IconInfoCircle,
    IconTrash,
    IconX,
  } from "@tabler/icons-svelte";
  import { fade, fly } from "svelte/transition";

  type Filter = "all" | "permanent" | "temporary";
  let filter = $state<Filter>("all");
  let copiedId = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  const items = $derived.by(() => {
    const all = popupManager.history;
    if (filter === "all") return all;
    return all.filter((n) => n.kind === filter);
  });

  const permanentCount = $derived(popupManager.history.filter((n) => n.kind === "permanent").length);
  const temporaryCount = $derived(popupManager.history.filter((n) => n.kind === "temporary").length);

  const ICON_BOX: Record<PopupType, string> = {
    destructive: "bg-destructive/15 text-destructive",
    warning: "bg-warning/15 text-warning",
    success: "bg-success/15 text-success",
    info: "bg-info/15 text-info",
  };

  function formatTime(ms: number): string {
    const diff = Date.now() - ms;
    if (diff < 60_000) return "Just now";
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  async function copyItem(n: Popup) {
    const text = n.title ? `${n.title}: ${n.message}` : n.message;
    try {
      await commands.copyText(text);
    } catch {
      await navigator.clipboard?.writeText(text);
    }
    copiedId = n.id;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedId === n.id) copiedId = null;
    }, 1500);
  }
</script>

{#if popupManager.centerOpen}
  <!-- Click-outside backdrop so pen/touch/mouse dismisses cleanly. -->
  <button
    type="button"
    data-ui="true"
    aria-label="Close notifications"
    class="fixed inset-0 z-65 bg-transparent cursor-default"
    transition:fade={{ duration: 120 }}
    onclick={() => popupManager.closeCenter()}
  ></button>

  <aside
    data-ui="true"
    aria-label="Notifications"
    in:fly={{ y: -8, duration: 180, opacity: 0 }}
    out:fly={{ y: -8, duration: 140, opacity: 0 }}
    class="fixed top-16 right-3 z-70 w-[min(25rem,calc(100vw-1.5rem))] max-h-[calc(100vh-5rem)] rounded-2xl bg-base-1/95 backdrop-blur-md shadow-xl border border-content-1/10 flex flex-col overflow-hidden"
  >
    <div class="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-content-1/10">
      <div class="flex items-center gap-2 min-w-0">
        <IconBell size={18} class="text-content-3 shrink-0" />
        <h2 class="font-display text-lg font-semibold truncate">Notifications</h2>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        {#if temporaryCount > 0 && permanentCount > 0}
          <button
            type="button"
            class="h-8 px-2.5 rounded-lg text-xs font-semibold text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all cursor-pointer"
            onclick={() => popupManager.clearTemporary()}
            title="Clear temporary notifications"
          >
            Clear recent
          </button>
        {/if}
        {#if popupManager.history.length > 0}
          <button
            type="button"
            class="w-9 h-9 grid place-items-center rounded-lg text-content-3 hover:text-destructive hover:bg-destructive/10 active:scale-90 transition-all cursor-pointer"
            aria-label="Clear all notifications"
            title="Clear all"
            onclick={() => popupManager.clearAll()}
          >
            <IconTrash size={17} />
          </button>
        {/if}
        <button
          type="button"
          class="w-9 h-9 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all cursor-pointer"
          aria-label="Close notifications"
          title="Close (Esc)"
          onclick={() => popupManager.closeCenter()}
        >
          <IconX size={18} />
        </button>
      </div>
    </div>

    {#if popupManager.history.length > 0}
      <div class="shrink-0 flex items-center gap-1 px-3 py-2 border-b border-content-1/10 bg-base-2/40">
        {#each [
          { id: "all", label: "All", count: popupManager.history.length },
          { id: "permanent", label: "Errors & warnings", count: permanentCount },
          { id: "temporary", label: "Recent", count: temporaryCount },
        ] as const as tab}
          <button
            type="button"
            class={[
              "h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer",
              filter === tab.id
                ? "bg-primary/15 text-primary"
                : "text-content-2 hover:text-content-1 hover:bg-overlay/30",
            ]}
            onclick={() => (filter = tab.id)}
          >
            <span>{tab.label}</span>
            {#if tab.count > 0}
              <span class="tabular-nums opacity-75">{tab.count}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}

    <div class="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5 min-h-0">
      {#if items.length === 0}
        <div class="py-10 px-4 text-center text-sm text-content-3">
          {popupManager.history.length === 0 ? "No notifications yet." : "Nothing in this category."}
        </div>
      {:else}
        {#each items as item (item.id)}
          {@const focused = popupManager.focusedId === item.id}
          <div
            class={[
              "rounded-xl p-2.5 flex items-start gap-2.5 border transition-colors",
              focused
                ? "bg-primary/10 border-primary/40"
                : "bg-base-2/60 border-content-1/10",
            ]}
          >
            <span
              class={[
                "w-8 h-8 shrink-0 rounded-lg grid place-items-center mt-0.5",
                ICON_BOX[item.type],
              ]}
            >
              {#if item.type === "destructive"}
                <IconAlertCircle size={17} />
              {:else if item.type === "warning"}
                <IconAlertTriangle size={17} />
              {:else if item.type === "success"}
                <IconCircleCheck size={17} />
              {:else}
                <IconInfoCircle size={17} />
              {/if}
            </span>

            <div class="flex-1 min-w-0 flex flex-col gap-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-content-3">
                  {item.kind === "permanent" ? "Alert" : "Recent"} · {formatTime(item.createdAt)}
                </span>
              </div>
              {#if item.title}
                <p class="text-sm font-semibold text-content-1 select-text break-words">
                  {item.title}
                </p>
              {/if}
              <p class="text-sm text-content-2 select-text break-words whitespace-pre-wrap">
                {item.message}
              </p>
              {#if item.action}
                {@const action = item.action}
                <div class="pt-1">
                  <button
                    type="button"
                    class="h-8 px-2.5 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 text-xs font-semibold active:scale-95 transition-all cursor-pointer"
                    onclick={async () => {
                      await action.onClick();
                    }}
                  >
                    {action.label}
                  </button>
                </div>
              {/if}
            </div>

            <div class="flex flex-col gap-0.5 shrink-0">
              <button
                type="button"
                class="w-8 h-8 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all cursor-pointer"
                aria-label="Copy notification"
                title={copiedId === item.id ? "Copied" : "Copy text"}
                onclick={() => copyItem(item)}
              >
                {#if copiedId === item.id}
                  <IconCheck size={15} class="text-success" />
                {:else}
                  <IconCopy size={15} />
                {/if}
              </button>
              <button
                type="button"
                class="w-8 h-8 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all cursor-pointer"
                aria-label="Dismiss notification"
                title="Dismiss"
                onclick={() => popupManager.dismiss(item.id)}
              >
                <IconX size={15} />
              </button>
            </div>
          </div>
        {/each}
      {/if}
    </div>
  </aside>
{/if}
