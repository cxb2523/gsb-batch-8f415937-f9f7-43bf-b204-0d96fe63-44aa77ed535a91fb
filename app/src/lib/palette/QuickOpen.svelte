<script lang="ts">
  import { page } from "$app/state";
  import { tick, untrack } from "svelte";
  import {
    IconAppWindow,
    IconBookmark,
    IconCommand,
    IconFile,
    IconFileSearch,
    IconNotebook,
    IconSearch,
    IconStar,
  } from "@tabler/icons-svelte";
  import { commandRegistry } from "#lib/commands/registry.svelte.ts";
  import { groups } from "#lib/editor/sections.ts";
  import { pageDateLabel } from "#lib/editor/pageDate.ts";
  import { openNotebook } from "#lib/library/actions.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { fsStore, loadNotebooks, pinnedStore, recentStore } from "#lib/state/fsStore.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { openAtPage, switchTab } from "#lib/util/notes.svelte.ts";
  import { commands as backend, type SearchHit } from "#lib/tauri/bindings.ts";
  import { rank } from "./fuzzy";
  import { palette } from "./palette.svelte";

  /*
   * Quick open (Ctrl+K or Ctrl+P, or the search button in the tab bar): one
   * list over the current note's pages and sections, open tabs, every
   * notebook, and commands. Typing narrows it down (fuzzy.ts); arrow keys
   * and Enter, or a tap, pick. With nothing typed it offers the bookmarked
   * pages, open tabs, recent notebooks and the commands.
   *
   * From two letters on it also searches inside every note (`search_notes`:
   * page names, sections, typed text, imported PDF text), listed after the
   * rest as "In notes"; picking one opens the note at that page.
   */

  /** Tabler icons are typed as classes, not as `Component`. */
  type Icon = typeof IconSearch;

  interface Item {
    key: string;
    kind: string;
    label: string;
    detail?: string;
    /** Matched too, but not shown (a notebook's tags). */
    keywords?: string;
    icon: Icon;
    run: () => unknown;
  }

  /** Rows shown at most. */
  const LIMIT = 40;

  let query = $state("");
  let selected = $state(0);
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLElement>();

  const inEditor = $derived(!!page.route.id?.startsWith("/edit") && !!tabManager.tab);

  function commands(): Item[] {
    return commandRegistry.list(inEditor ? "editor" : "dashboard").map((cmd) => {
      const label = typeof cmd.label === "function" ? cmd.label() : cmd.label!;
      const detail =
        cmd.shortcutLabel ??
        (Array.isArray(cmd.shortcut) ? cmd.shortcut[0] : cmd.shortcut);
      return {
        key: `cmd-${cmd.id}`,
        kind: "Command",
        label,
        detail,
        icon: cmd.icon ?? IconCommand,
        run: () => cmd.run(),
      };
    });
  }

  function pages(): Item[] {
    if (!inEditor) return [];
    const ps = contentManager.pages;
    const pageItems = ps.map((p, i) => ({
      key: `page-${p.id}`,
      kind: p.bookmarked ? "Bookmark" : "Page",
      label: `${i + 1} · ${p.name}`,
      detail: [p.section?.name, pageDateLabel(p)].filter(Boolean).join(" · ") || undefined,
      icon: p.bookmarked ? IconStar : IconFile,
      run: () => (contentManager.currentPage = i),
    }));
    const sections = groups(ps).flatMap((g) =>
      g.section
        ? [
            {
              key: `section-${g.section.id}`,
              kind: "Section",
              label: g.section.name,
              detail: g.pages.length === 1 ? "1 page" : `${g.pages.length} pages`,
              icon: IconBookmark,
              run: () => (contentManager.currentPage = g.start),
            },
          ]
        : [],
    );
    return [...sections, ...pageItems];
  }

  function tabs(): Item[] {
    return tabManager.tabs.flatMap((t, i) =>
      i === tabManager.activeTab
        ? []
        : [
            {
              key: `tab-${t.note.meta.id}`,
              kind: "Open tab",
              label: t.note.meta.title,
              detail: `Ctrl+${i + 1}`,
              icon: IconAppWindow,
              run: () => switchTab(i),
            },
          ],
    );
  }

  function notebooks(files = fsStore.store.allFiles): Item[] {
    const open = new Set(tabManager.tabs.map((t) => t.path));
    return files
      .filter((f) => !open.has(f.path))
      .map((f) => ({
        key: `note-${f.path}`,
        kind: "Notebook",
        label: f.title,
        detail: [f.folder, ...f.tags.map((t) => `#${t}`)].filter(Boolean).join(" · ") || undefined,
        keywords: f.tags.join(" "),
        icon: IconNotebook,
        run: () => openNotebook(f),
      }));
  }

  // Search inside the notes, a moment after typing stops.
  let hits = $state<SearchHit[]>([]);
  $effect(() => {
    const q = query.trim();
    if (!palette.open || q.length < 2) {
      hits = [];
      return;
    }
    const timer = setTimeout(async () => {
      const found = await backend.searchNotes(q);
      if (query.trim() === q) hits = found;
    }, 150);
    return () => clearTimeout(timer);
  });

  /** Page hits only: a note matching by title is already in the list above. */
  function inNotes(): Item[] {
    return hits
      .filter((h) => h.page !== null)
      .map((h) => ({
        key: `hit-${h.path}-${h.page}`,
        kind: "In notes",
        label: `${h.title} · ${h.page_name ?? `Page ${h.page! + 1}`}`,
        detail: h.snippet ?? undefined,
        icon: IconFileSearch,
        run: () => openAtPage(h.path, h.page),
      }));
  }

  const results = $derived.by((): Item[] => {
    if (!palette.open) return [];
    const q = query.trim();
    if (!q) {
      const bookmarks = pages().filter((p) => p.kind === "Bookmark");
      // Pinned notebooks first, then recent ones that are not pinned.
      const pinned = notebooks(pinnedStore.store.map((e) => e.file)).map((i) => ({ ...i, kind: "Pinned" }));
      const pinnedPaths = new Set(pinnedStore.store.map((e) => e.file.path));
      const recent = notebooks(recentStore.store.map((e) => e.file).filter((f) => !pinnedPaths.has(f.path)));
      return [...pinned, ...bookmarks, ...tabs(), ...recent, ...commands()].slice(0, LIMIT);
    }
    const all = [...pages(), ...tabs(), ...notebooks(), ...commands()];
    const local = rank(all, q, (i) => `${i.label} ${i.detail ?? ""} ${i.keywords ?? ""}`).slice(0, LIMIT / 2);
    return [...local, ...inNotes()].slice(0, LIMIT);
  });

  // Fresh each time: empty query, first row, focused field, an up-to-date index.
  $effect(() => {
    if (!palette.open) return;
    untrack(() => {
      query = "";
      selected = 0;
      tick().then(() => input?.focus());
      loadNotebooks();
    });
  });
  $effect(() => {
    void query;
    selected = 0;
  });
  // Keep the selected row in view while arrowing through a long list.
  $effect(() => {
    list?.querySelector(`[data-row="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  });

  function pick(item: Item | undefined) {
    if (!item) return;
    palette.open = false;
    item.run();
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selected = Math.min(selected + 1, results.length - 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selected = Math.max(selected - 1, 0);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(results[selected]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      palette.open = false;
    }
  }
</script>

{#if palette.open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-[60] bg-base-3/50 backdrop-blur-sm" onclick={() => (palette.open = false)}>
    <div
      class="mx-auto mt-[12vh] w-[min(40rem,calc(100%-2rem))] max-h-[70vh] flex flex-col rounded-2xl bg-base-1 shadow-lg border border-content-1/10 overflow-hidden"
      onclick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label="Quick open"
      tabindex="-1"
    >
      <label class="flex flex-row items-center gap-3 px-4 h-14 border-b border-content-1/10 shrink-0">
        <IconSearch class="text-content-3 shrink-0" />
        <input
          bind:this={input}
          bind:value={query}
          onkeydown={keydown}
          class="flex-1 bg-transparent text-lg focus:outline-none"
          placeholder={inEditor ? "Pages, notebooks, commands…" : "Notebooks, commands…"}
          aria-label="Search"
          aria-controls="quick-open-results"
          aria-activedescendant={results.length ? `quick-open-${selected}` : undefined}
          autocomplete="off"
          spellcheck="false"
        />
        <kbd class="text-xs text-content-3 shrink-0">Esc</kbd>
      </label>
      <ul bind:this={list} id="quick-open-results" class="flex-1 overflow-y-auto p-1.5" role="listbox">
        {#each results as item, i (item.key)}
          <li
            id="quick-open-{i}"
            data-row={i}
            role="option"
            aria-selected={i === selected}
            class={[
              "flex flex-row items-center gap-3 px-3 h-12 rounded-xl cursor-pointer",
              i === selected ? "bg-primary/15 text-content-1" : "text-content-2",
            ]}
            onpointermove={() => (selected = i)}
            onclick={() => pick(item)}
          >
            <item.icon size={20} class="shrink-0 opacity-80" />
            <span class="flex-1 min-w-0 flex flex-col leading-tight">
              <span class="truncate">{item.label}</span>
              {#if item.detail}<span class="truncate text-xs text-content-3">{item.detail}</span>{/if}
            </span>
            <span class="shrink-0 text-xs text-content-3">{item.kind}</span>
          </li>
        {:else}
          <li class="px-3 py-6 text-center text-content-3">Nothing matches “{query}”.</li>
        {/each}
      </ul>
    </div>
  </div>
{/if}
