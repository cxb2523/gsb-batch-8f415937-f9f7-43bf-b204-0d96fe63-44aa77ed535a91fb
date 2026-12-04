<script module lang="ts">
  /** Its `overlayManager` name. */
  export const JOT_PAGE_PICKER = "jotPagePicker";
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { IconArrowLeft, IconBook, IconSearch } from "@tabler/icons-svelte";
  import { fsStore } from "#lib/state/fsStore.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { sessionAssets, type Assets } from "#lib/editor/assets.ts";
  import { commands, type JotPageRef, type Page } from "#lib/tauri/bindings.ts";
  import Overlay from "./Overlay.svelte";
  import PageThumbnail from "./PageThumbnail.svelte";

  /*
   * Picks the page a jot note points to: a notebook first, then one of its
   * pages by thumbnail. A notebook that is not open is read just for this
   * (`peekNote`, which leaves the recent list alone) and let go on leaving.
   */

  let {
    current,
    onPick,
  }: {
    /** The jot's page so far: its notebook opens straight away. */
    current?: JotPageRef | null;
    onPick: (ref: JotPageRef) => void;
  } = $props();

  const visible = $derived(overlayManager.open === JOT_PAGE_PICKER);

  interface Notebook {
    path: string;
    title: string;
    folder: string | null;
    preview: string | null;
    open: boolean;
  }

  interface Chosen {
    path: string;
    title: string;
    noteId: string;
    pages: Page[];
    assets: Assets;
    /** Set when read for the picker: closed again afterwards. */
    session?: string;
  }

  let query = $state("");
  let chosen = $state.raw<Chosen>();
  let loading = $state(false);
  let search = $state<HTMLInputElement>();

  const notebooks = $derived.by((): Notebook[] => {
    const open = new Set(tabManager.tabs.map((t) => t.path).filter(Boolean));
    const list = fsStore.store.allFiles
      .map((f) => ({ path: f.path, title: f.title || "Untitled", folder: f.folder, preview: f.preview, open: open.has(f.path), edited: f.edited_at }))
      // Open notebooks first, then the most recently edited.
      .sort((a, b) => Number(b.open) - Number(a.open) || b.edited.localeCompare(a.edited));
    const q = query.trim().toLowerCase();
    return q ? list.filter((n) => `${n.title} ${n.folder ?? ""}`.toLowerCase().includes(q)) : list;
  });

  function release() {
    if (chosen?.session) commands.closeAssetSession(chosen.session);
    chosen = undefined;
  }

  async function choose(n: { path: string; title: string }) {
    if (loading) return;
    const tab = tabManager.tabs.find((t) => t.path === n.path);
    if (tab) {
      chosen = {
        path: n.path,
        title: tab.note.meta.title || n.title,
        noteId: tab.note.meta.id,
        pages: tab.note.content.pages,
        assets: sessionAssets(tab.assets),
      };
      return;
    }
    loading = true;
    try {
      const data = await commands.peekNote(n.path);
      if (!data) return;
      // Closed in the meantime: nobody will release it.
      if (!visible) return void commands.closeAssetSession(data.assets);
      chosen = {
        path: n.path,
        title: data.note_data.meta.title || n.title,
        noteId: data.note_data.meta.id,
        pages: data.note_data.content.pages,
        assets: sessionAssets(data.assets),
        session: data.assets,
      };
    } finally {
      loading = false;
    }
  }

  function pick(page: Page, index: number) {
    if (!chosen) return;
    onPick({
      path: chosen.path,
      note_id: chosen.noteId,
      note_title: chosen.title,
      page_id: page.id,
      page_number: index + 1,
    });
    close();
  }

  function close() {
    if (overlayManager.open === JOT_PAGE_PICKER) overlayManager.close();
  }

  // Opening starts at the jot's notebook, if it has one; closing lets go.
  $effect(() => {
    const shown = visible;
    untrack(() => {
      if (!shown) return release();
      query = "";
      if (current?.path) choose({ path: current.path, title: current.note_title });
      else queueMicrotask(() => search?.focus());
    });
  });

  /** A section name above the first page of each run. */
  function sectionStart(pages: Page[], i: number) {
    const s = pages[i].section;
    return s && pages[i - 1]?.section?.id !== s.id ? s.name : undefined;
  }
</script>

<Overlay title={chosen ? chosen.title : "Link a page"} closeCb={close} {visible}>
  {#if chosen}
    {@const c = chosen}
    <button
      class="self-start shrink-0 flex flex-row items-center gap-1.5 px-3 h-9 rounded-xl text-sm text-content-2 hover:text-content-1 hover:bg-overlay/30 active:scale-95 transition-all"
      onclick={() => {
        release();
        queueMicrotask(() => search?.focus());
      }}
    >
      <IconArrowLeft size={16} /> All notebooks
    </button>
    <div class="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
      {#each c.pages as page, i (page.id)}
        {@const section = sectionStart(c.pages, i)}
        {@const linked = current?.page_id === page.id}
        {#if section}
          <p class="col-span-full pt-2 text-xs font-semibold uppercase tracking-wide text-content-3">{section}</p>
        {/if}
        <button
          class={[
            "flex flex-col gap-1.5 p-1.5 rounded-xl text-left transition-all active:scale-95",
            linked ? "bg-primary/15 ring-2 ring-primary" : "hover:bg-overlay/30",
          ]}
          onclick={() => pick(page, i)}
          aria-label="Page {i + 1}{page.name ? `, ${page.name}` : ''}"
        >
          <PageThumbnail {page} assets={c.assets} maxSize={200} />
          <span class="px-1 text-xs text-content-2 truncate">
            <span class="font-semibold tabular-nums">{i + 1}</span>{page.name ? ` · ${page.name}` : ""}
          </span>
        </button>
      {/each}
    </div>
  {:else}
    <!-- Stays at the top while the notebooks scroll under it. -->
    <div class="sticky -top-4 z-10 shrink-0 -mx-4 -mt-4 px-4 pt-4 pb-1 bg-base-1">
      <label
        class="flex flex-row items-center gap-3 px-4 h-12 rounded-xl bg-base-2 border border-content-1/10 focus-within:ring-2 focus-within:ring-primary"
      >
        <IconSearch size={20} class="text-content-3 shrink-0" />
        <input
          bind:this={search}
          bind:value={query}
          class="flex-1 min-w-0 h-full bg-transparent text-base focus:outline-none"
          placeholder="Search notebooks"
          onkeydown={(e) => {
            if (e.key === "Enter" && notebooks[0]) choose(notebooks[0]);
          }}
        />
      </label>
    </div>
    <div class="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3" aria-busy={loading}>
      {#each notebooks as n (n.path)}
        <button
          class="flex flex-col gap-1.5 p-1.5 rounded-xl text-left hover:bg-overlay/30 active:scale-95 transition-all disabled:opacity-50"
          disabled={loading}
          onclick={() => choose(n)}
        >
          <div class="w-full aspect-[1/1.41] rounded-md overflow-hidden bg-base-3 grid place-items-center">
            {#if n.preview}
              <img src={n.preview} alt="" class="max-w-full max-h-full object-contain" draggable="false" />
            {:else}
              <IconBook class="text-content-3" />
            {/if}
          </div>
          <span class="px-1 text-sm truncate">{n.title}</span>
          {#if n.folder || n.open}
            <span class="px-1 -mt-1.5 text-xs text-content-3 truncate">
              {n.open ? "Open" : ""}{n.open && n.folder ? " · " : ""}{n.folder ?? ""}
            </span>
          {/if}
        </button>
      {:else}
        <p class="col-span-full text-sm text-content-3">No notebook matches.</p>
      {/each}
    </div>
  {/if}
</Overlay>
