<script lang="ts">
  import { titleBar } from "#lib/state/titleBar.svelte.ts";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { handleSave, saveTab } from "#lib/editor/handleSave.svelte.ts";
  import { contextMenu, type MenuItem } from "#lib/state/contextMenu.svelte.ts";
  import { linkedNotes } from "#lib/state/linkedNotes.svelte.ts";
  import { commands } from "#lib/tauri/bindings.ts";
  import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
  import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
  import { editorComponents } from "#lib/state/editorComponents.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import type { Tab } from "#lib/state/tab.svelte.ts";
  import { popupManager } from "#lib/state/popupManager.svelte.ts";
  import WindowControls from "./WindowControls.svelte";
  import { presenter } from "#lib/present/presenter.svelte.ts";
  import {
    IconDeviceFloppy,
    IconFileExport,
    IconPresentation,
    IconPresentationOff,
    IconHome,
    IconNotebook,
    IconNotebookOff,
    IconSettings,
    IconX,
    IconSearch,
    IconExternalLink,
    IconCopy,
    IconLink,
    IconBell,
  } from "@tabler/icons-svelte";
  import { palette } from "#lib/palette/palette.svelte.ts";

  let tabs = $state<Record<string, HTMLDivElement>>({});

  function assignTab(element: HTMLDivElement, id: string) {
    tabs[id] = element;
    return {
      destroy() {
        if (tabs[id] === element) delete tabs[id];
      },
    };
  }

  function horizontalWheel(node: HTMLElement) {
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      node.scrollLeft += e.deltaY + e.deltaX;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return {
      destroy() {
        node.removeEventListener("wheel", onWheel);
      },
    };
  }

  $effect(() => {
    if (!tabManager.tab) return;
    const t = tabs[tabManager.tab.note.meta.id];
    if (t) t.scrollIntoView({ behavior: "instant" });
  });

  /** Tabs share the bar with the window controls unless the OS draws them. */
  const merged = $derived(!titleBar.system);
  const hasTabs = $derived(tabManager.tabs.length > 0);
  const hasActiveTab = $derived(tabManager.activeTab !== -1);

  function updateTab(index: number) {
    textEditor.commit();
    lassoManager.reset();
    tabManager.activeTab = index;
  }

  /**
   * Moves `tab` into a new editor window. It is saved first: the new window
   * opens the file, so anything unsaved would be lost.
   */
  async function moveToNewWindow(tab: Tab) {
    if (tab.isLinked) {
      popupManager.add({ type: "info", message: "This notebook is open in another window too, so it cannot move." });
      return;
    }
    textEditor.commit();
    if (tab.savePromise) await tab.savePromise;
    if ((tab.unsaved || !tab.path) && !(await saveTab(tab, { silent: true }))) {
      popupManager.add({ type: "destructive", message: "The notebook could not be saved, so it stays in this window." });
      return;
    }
    const index = tabManager.tabs.indexOf(tab);
    const path = tab.path;
    // Edited while saving: the file on disk is behind.
    if (index === -1 || !path || tab.unsaved) return;
    tabManager.remove(index, true);
    await commands.openInNewWindow(path);
  }

  function tabMenu(tab: Tab): MenuItem[] {
    return [
      {
        label: "Duplicate in new window",
        icon: IconCopy,
        onSelect: () => linkedNotes.duplicateInNewWindow(tab),
      },
      {
        label: "Move to new window",
        icon: IconExternalLink,
        disabled: tab.isLinked,
        onSelect: () => moveToNewWindow(tab),
      },
      {
        label: "Close tab",
        icon: IconX,
        onSelect: () => {
          const i = tabManager.tabs.indexOf(tab);
          if (i !== -1) tabManager.remove(i);
        },
      },
    ];
  }

  /** Pixels a tab is dragged down, out of the bar, to move it into a new window. */
  const TEAR_OFF = 48;

  function onTabPointerDown(tab: Tab, e: PointerEvent) {
    if (e.button !== 0 || tab.isLinked) return;
    if (e.target instanceof HTMLElement && e.target.closest("[data-no-tear]")) return;
    const startY = e.clientY;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId || ev.clientY - startY <= TEAR_OFF) return;
      cleanup();
      moveToNewWindow(tab);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  }
</script>

<!--
  data-tauri-drag-region makes empty parts of the bar move the window (and
  double-click maximise) when the title bar is merged. It only applies to the
  element itself, not its children, so buttons and tabs keep working.
-->
<div
  data-tauri-drag-region={merged ? true : undefined}
  class={[
    "flex gap-2 flex-row w-full bg-base-2 overflow-hidden px-2 transition-all shrink-0",
    hasTabs || merged ? "h-14 py-2" : "h-0 py-0",
  ]}
>
  {#if hasTabs}
  <button
    class={[
      "aspect-square h-full transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl sticky left-0 active:scale-90 border-2",
      {
        "bg-overlay/5 hover:bg-overlay/30 border-content-1/10":
          tabManager.activeTab !== -1,
        "bg-overlay/20 hover:bg-overlay/30 border-content-1/25":
          tabManager.activeTab === -1,
      },
    ]}
    onclick={() => {
      updateTab(-1);
      goto(resolve("/(dashboard)"));
    }}
    aria-label="Home"
  >
    <IconHome />
  </button>
  <button
    class="aspect-square h-full transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl sticky left-0 active:scale-90 border-2 bg-overlay/5 hover:bg-overlay/30 border-content-1/10"
    onclick={() => palette.toggle()}
    aria-label="Quick open"
    title="Quick open: pages, notebooks, commands (Ctrl+K)"
  >
    <IconSearch />
  </button>
  <div
    id="tab-bar"
    data-tauri-drag-region={merged ? true : undefined}
    class="flex gap-2 flex-row flex-1 min-w-0 h-full bg-base-2 overflow-y-hidden transition-all overflow-x-auto relative"
    use:horizontalWheel
  >
    {#each tabManager.tabs as tab, i (`tabs-${tab.note.meta.id}`)}
      {@const active = tabManager.activeTab === i}
      <div
        class={[
          "h-full shrink-0 max-w-72 transition-all rounded-xl p-2 flex flex-row gap-2 z-0 group border-2 items-center font-semibold group",
          {
            "bg-overlay/5 hover:bg-overlay/30 text-content-2 hover:text-content-1 border-content-1/10":
              !active,
            "bg-overlay/20 hover:bg-overlay/30 text-content-2 hover:text-content-1 border-content-1/25":
              active,
          },
        ]}
        role="tab"
        tabindex={-1}
        use:assignTab={tab.note.meta.id}
        use:contextMenu={() => ({ title: tab.note.meta.title, items: tabMenu(tab) })}
        onpointerdown={(e) => onTabPointerDown(tab, e)}
      >
        <button
          class="flex-1 flex items-center w-full h-full min-w-0"
          onpointerdown={(e) => {
            if (e.button !== 1) return;
            e.preventDefault();
            tabManager.remove(i, e.shiftKey);
          }}
          onclick={() => {
            updateTab(i);
            goto(
              resolve("/edit/[id]", { id: tabManager.tabs[i].note.meta.id }),
            );
          }}
        >
          <p class="truncate flex items-center gap-1.5" title={tab.note.meta.title}>
            {#if tab.isLinked}
              <IconLink
                size={14}
                class="text-primary shrink-0"
                aria-label="Synced with another window"
              />
            {/if}
            <span class="truncate">{`${tab.note.meta.title}${tab.unsaved ? " *" : ""}`}</span>
          </p>
        </button>
        {#if active && tab.unsaved}
          <button
            data-no-tear
            class="w-9 h-9 -my-1 grid place-items-center rounded-lg opacity-50 hover:opacity-100 hover:text-success hover:bg-overlay/30 transition-all"
            aria-label="Save"
            title="Save (Ctrl+S)"
            onclick={async () => {
              await handleSave(false);
            }}
          >
            <IconDeviceFloppy />
          </button>
        {/if}
        <button
          data-no-tear
          class="w-9 h-9 -my-1 -mr-1 grid place-items-center rounded-lg opacity-50 hover:opacity-100 hover:text-destructive hover:bg-overlay/30 transition-all"
          aria-label="Close {tab.note.meta.title}"
          onclick={() => {
            tabManager.remove(i);
          }}
        >
          <IconX />
        </button>
      </div>
    {/each}
  </div>
  {#if hasActiveTab}
  <button
    class="aspect-square h-full transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl sticky left-0 bg-overlay/5 hover:bg-overlay/30 active:scale-90 border-2 border-content-1/10"
    onclick={() => {
      editorComponents.toggleRightBar();
    }}
    aria-label={editorComponents.rightBarOpen ? "Hide pages and layers" : "Show pages and layers"}
    title="Pages and layers"
  >
    {#if editorComponents.rightBarOpen}
      <IconNotebookOff />
    {:else}
      <IconNotebook />
    {/if}
  </button>
  <button
    class="aspect-square h-full transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl sticky left-0 bg-overlay/5 hover:bg-overlay/30 active:scale-90 border-2 border-content-1/10"
    onclick={() => {
      if (tabManager.tab)
        goto(resolve("/export/[id]", { id: tabManager.tab.note.meta.id }));
    }}
    aria-label="Export"
    title="Export (Ctrl+E)"
  >
    <IconFileExport />
  </button>
  <button
    class={[
      "aspect-square h-full transition-all cursor-pointer flex items-center justify-center rounded-xl sticky left-0 active:scale-90 border-2",
      presenter.active
        ? "bg-destructive/20 text-destructive border-destructive/50 hover:bg-destructive/30"
        : "text-content-2 hover:text-content-1 bg-overlay/5 hover:bg-overlay/30 border-content-1/10",
    ]}
    onclick={async () => {
      if (!presenter.active && tabManager.tab)
        await goto(resolve("/edit/[id]", { id: tabManager.tab.note.meta.id }));
      await presenter.toggle();
    }}
    aria-label={presenter.active ? "Stop presenting" : "Present on a second screen"}
    title={presenter.active ? "Stop presenting (F5)" : "Present on a second screen (F5)"}
  >
    {#if presenter.active}<IconPresentationOff />{:else}<IconPresentation />{/if}
  </button>
  <button
    class="aspect-square h-full transition-all cursor-pointer flex items-center justify-center text-content-2 hover:text-content-1 rounded-xl sticky left-0 bg-overlay/5 hover:bg-overlay/30 active:scale-90 border-2 border-content-1/10"
    onclick={() => {
      overlayManager.setOpen("notebook-settings");
    }}
    aria-label="Notebook settings and export"
    title="Notebook settings and export"
  >
    <IconSettings />
  </button>
  {/if}
  {/if}
  <!-- With no tabs the bell lives in the dashboard sidebar instead (slots/builtin.ts). -->
  {#if hasTabs}
    <button
      class={[
        "relative aspect-square h-full transition-all cursor-pointer flex items-center justify-center rounded-xl active:scale-90 border-2 shrink-0",
        popupManager.centerOpen
          ? "bg-primary/15 text-primary border-primary/40"
          : "text-content-2 hover:text-content-1 bg-overlay/5 hover:bg-overlay/30 border-content-1/10",
      ]}
      onclick={() => popupManager.toggleCenter()}
      aria-label="Notifications"
      title="Notifications"
    >
      <IconBell size={20} />
      {#if popupManager.unreadPermanentCount > 0}
        <span
          class={[
            "absolute -top-1 -right-1 min-w-4.5 h-4.5 px-1 rounded-full text-[10px] font-bold grid place-items-center tabular-nums",
            popupManager.hasUnreadDestructive
              ? "bg-destructive text-destructive-content"
              : "bg-warning text-warning-content",
          ]}
        >
          {popupManager.unreadPermanentCount > 9 ? "9+" : popupManager.unreadPermanentCount}
        </span>
      {/if}
    </button>
  {/if}
  {#if merged}
    <!-- Always-free strip to grab the window, even when tabs fill the bar. -->
    <div
      data-tauri-drag-region
      class={["h-full shrink-0", hasTabs ? "w-14" : "flex-1"]}
      aria-hidden="true"
    ></div>
    <WindowControls />
  {/if}
</div>
