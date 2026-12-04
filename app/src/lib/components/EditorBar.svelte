<script lang="ts">
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { editorComponents } from "#lib/state/editorComponents.svelte.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import {
    IconArrowDown,
    IconArrowUp,
    IconCheck,
    IconChevronDown,
    IconChevronRight,
    IconChevronUp,
    IconCursorText,
    IconDots,
    IconEye,
    IconEyeOff,
    IconFileTypePdf,
    IconGridDots,
    IconLayoutGrid,
    IconLock,
    IconLockOpen,
    IconPencil,
    IconPlus,
    IconStar,
    IconStarFilled,
    IconTrash,
    IconLayoutList,
    IconPhoto,
  } from "@tabler/icons-svelte";
  import { contextMenu, type MenuItem } from "#lib/state/contextMenu.svelte.ts";
  import { isContentLayer, isPatternLayer, isPdfLayer } from "#lib/editor/layers.ts";
  import type { Layer } from "#lib/tauri/bindings.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { pageDateLabel } from "#lib/editor/pageDate.ts";
  import PageThumbnail from "./PageThumbnail.svelte";
  import { groups, stepPage } from "#lib/editor/sections.ts";
  import { pickFiles } from "#lib/editor/import/image.ts";
  import { pdfImport } from "#lib/editor/import/pdfImport.svelte.ts";

  const iconBtn =
    "w-10 h-10 shrink-0 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all disabled:opacity-30 disabled:pointer-events-none";
  const layerBtn =
    "w-8 h-9 shrink-0 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 active:scale-90 transition-all disabled:opacity-30 disabled:pointer-events-none";

  /** Id of the layer being renamed. Cleared on cancel, commit and page change,
   *  so the blur Chromium fires when the input is removed saves nothing. */
  let renaming = $state<string | null>(null);

  $effect(() => {
    void contentManager.page.id;
    renaming = null;
  });

  function selectAll(node: HTMLInputElement) {
    requestAnimationFrame(() => {
      node.focus();
      node.select();
    });
  }

  function startRename(id: string) {
    renaming = id;
  }

  function commitRename(i: number, layer: Layer, raw: string) {
    // Already committed, cancelled, or the page changed under the input.
    if (renaming !== layer.id) return;
    renaming = null;
    const name = raw.trim();
    if (name && name !== layer.name) contentManager.setLayerProps(i, { name });
  }

  const contentLayerCount = $derived(contentManager.layers.filter(isContentLayer).length);

  function layerMenu(layer: Layer, i: number): MenuItem[] {
    const content = isContentLayer(layer);
    return [
      { label: "Rename…", icon: IconCursorText, onSelect: () => startRename(layer.id) },
      {
        label: layer.visible ? "Hide layer" : "Show layer",
        icon: layer.visible ? IconEyeOff : IconEye,
        onSelect: () => contentManager.setLayerProps(i, { visible: !layer.visible }),
      },
      ...(content
        ? [
            {
              label: layer.locked ? "Unlock layer" : "Lock layer",
              icon: layer.locked ? IconLockOpen : IconLock,
              onSelect: () => contentManager.setLayerProps(i, { locked: !layer.locked }),
            },
          ]
        : []),
      {
        label: "Move up",
        icon: IconArrowUp,
        disabled: i === contentManager.layers.length - 1,
        onSelect: () => contentManager.moveLayer(i, i + 1),
      },
      {
        label: "Move down",
        icon: IconArrowDown,
        disabled: i === 0,
        onSelect: () => contentManager.moveLayer(i, i - 1),
      },
      ...(content
        ? [
            {
              label: "Delete layer",
              icon: IconTrash,
              destructive: true,
              separator: true,
              disabled: contentLayerCount <= 1,
              onSelect: () => contentManager.deleteLayer(i),
            },
          ]
        : []),
    ];
  }

  /** Pages as a list without thumbnails (a setting, so it stays as chosen). */
  const compact = $derived(settingsStore.store.compact_page_list);

  async function insertPdf() {
    const [file] = await pickFiles("application/pdf,.pdf");
    if (file) await pdfImport.start(file);
  }
</script>

<aside
  class={[
    "overflow-x-hidden transition-all bg-base-1 h-full shrink-0 flex flex-col gap-3",
    {
      "w-72 max-w-[40%] p-2": editorComponents.rightBarOpen,
      "w-0": !editorComponents.rightBarOpen,
    },
  ]}
  aria-label="Pages and layers"
>
  <div class="w-full p-1 rounded-xl bg-base-2 shrink-0" role="tablist">
    <div class="w-full relative flex flex-row tracking-wide text-center font-semibold">
      <div
        class={[
          "rounded-lg bg-overlay/20 absolute h-full w-1/2 transition-all duration-100",
          editorComponents.rightBarOption === "pages" ? "left-0" : "left-1/2",
        ]}
      ></div>
      {#each [["pages", "Pages"], ["layers", "Layers"]] as const as [id, label] (id)}
        <button
          role="tab"
          aria-selected={editorComponents.rightBarOption === id}
          class="relative rounded-lg p-2 flex-1"
          onclick={() => (editorComponents.rightBarOption = id)}>{label}</button
        >
      {/each}
    </div>
  </div>

  <div class="flex-1 overflow-y-auto min-h-0">
    {#if editorComponents.rightBarOption === "pages"}
      <div class="mb-3 flex flex-row gap-2">
        <button
          class="flex-1 p-2 rounded-xl flex flex-row gap-2 items-center justify-center text-content-2 hover:text-content-1 hover:bg-overlay/30 border-2 border-content-1/15 transition-all active:scale-95"
          onclick={() => overlayManager.setOpen("pages")}
          title="All pages (Ctrl+G)"
        >
          <IconLayoutGrid size={20} /> All pages
        </button>
        <button
          class="w-11 shrink-0 grid place-items-center rounded-xl text-content-2 hover:text-content-1 hover:bg-overlay/30 border-2 border-content-1/15 transition-all active:scale-95"
          onclick={() => updateSettings({ compact_page_list: !compact })}
          aria-label={compact ? "Show thumbnails" : "Show as a list"}
          aria-pressed={compact}
          title={compact ? "Show page thumbnails" : "List pages without thumbnails"}
        >
          {#if compact}<IconPhoto size={20} />{:else}<IconLayoutList size={20} />{/if}
        </button>
      </div>
      {#if contentManager.bookmarks.length}
        <section class="mb-3 p-1 rounded-xl bg-base-2" aria-label="Bookmarks">
          <h3 class="px-2 pt-1 pb-1 text-xs font-semibold uppercase tracking-wide text-content-3">Bookmarks</h3>
          <ul class="flex flex-col">
            {#each contentManager.bookmarks as i (contentManager.pages[i].id)}
              {@const page = contentManager.pages[i]}
              <li>
                <button
                  class={[
                    "w-full h-10 px-2 flex flex-row items-center gap-2 rounded-lg text-left hover:bg-overlay/30 active:scale-[0.98] transition-all",
                    contentManager.currentPage === i && "bg-primary/10 text-primary",
                  ]}
                  onclick={() => (contentManager.currentPage = i)}
                  title="Go to page {i + 1}"
                >
                  <IconStarFilled size={16} class="shrink-0 text-warning" />
                  <span class="text-sm text-content-3 tabular-nums w-5">{i + 1}</span>
                  <span class="flex-1 truncate text-sm">{page.name}</span>
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
      <ol class={["flex flex-col pb-2", compact ? "gap-1" : "gap-3"]}>
        {#each groups(contentManager.pages) as g (g.section?.id ?? `none-${g.start}`)}
          {@const collapsed = !!g.section && contentManager.isCollapsed(g.section.id)}
          {#if g.section}
            {@const s = g.section}
            <li class="flex flex-row items-center gap-1 -mb-1">
              <button
                class="flex-1 min-w-0 h-9 px-1 flex flex-row items-center gap-1 rounded-lg text-left hover:bg-overlay/20"
                onclick={() => contentManager.toggleSection(s.id)}
                aria-expanded={!collapsed}
              >
                {#if collapsed}<IconChevronRight size={18} class="shrink-0 text-content-3" />{:else}<IconChevronDown size={18} class="shrink-0 text-content-3" />{/if}
                <span class="truncate font-semibold">{s.name}</span>
                <span class="text-xs text-content-3 tabular-nums">{g.pages.length}</span>
              </button>
            </li>
          {/if}
          {#if !collapsed}
            {#each g.pages as page, k (page.id)}
              {@const i = g.start + k}
              {@const active = contentManager.currentPage === i}
              <li
                class={[
                  "rounded-xl border-2 transition-all",
                  active ? "border-primary bg-primary/10" : "border-transparent hover:bg-overlay/20",
                ]}
              >
                {#if !compact}
                  <button
                    class="w-full p-2 pb-0 active:scale-[0.98] transition-all"
                    onclick={() => (contentManager.currentPage = i)}
                    aria-current={active ? "page" : undefined}
                    aria-label="Open {page.name}"
                  >
                    <PageThumbnail {page} />
                  </button>
                {/if}
                <div class={["flex flex-row items-center gap-1 px-2", compact ? "py-0.5" : "py-1"]}>
                  <span class="text-sm text-content-3 tabular-nums w-5">{i + 1}</span>
                  {#if compact}
                    <!-- Without a thumbnail, the name opens the page. -->
                    <button
                      class="flex-1 min-w-0 flex flex-col items-start text-left active:scale-[0.98] transition-all"
                      onclick={() => (contentManager.currentPage = i)}
                      aria-current={active ? "page" : undefined}
                      aria-label="Open {page.name}"
                    >
                      <span class="w-full truncate text-sm font-medium">{page.name}</span>
                      {#if page.created_at}
                        <span class="w-full truncate text-xs text-content-3">{pageDateLabel(page)}</span>
                      {/if}
                    </button>
                  {:else}
                    <span class="flex-1 truncate text-left text-sm font-medium">{page.name}</span>
                  {/if}
                  <button
                    class={[iconBtn, page.bookmarked && "text-warning hover:text-warning"]}
                    onclick={() => contentManager.toggleBookmark(i)}
                    aria-label={page.bookmarked ? `Remove bookmark from ${page.name}` : `Bookmark ${page.name}`}
                    aria-pressed={!!page.bookmarked}
                    title={page.bookmarked ? "Remove bookmark" : "Bookmark"}
                  >
                    {#if page.bookmarked}<IconStarFilled size={18} />{:else}<IconStar size={18} />{/if}
                  </button>
                  <button
                    class={iconBtn}
                    disabled={i === 0}
                    onclick={() => contentManager.restructure("Move page", (p) => stepPage(p, i, -1))}
                    aria-label="Move {page.name} up"
                    title="Move up"
                  >
                    <IconArrowUp size={18} />
                  </button>
                  <button
                    class={iconBtn}
                    disabled={i === contentManager.pages.length - 1}
                    onclick={() => contentManager.restructure("Move page", (p) => stepPage(p, i, 1))}
                    aria-label="Move {page.name} down"
                    title="Move down"
                  >
                    <IconArrowDown size={18} />
                  </button>
                  <button
                    class={iconBtn}
                    onclick={() => overlayManager.setOpen(`pagesettings-${i}`)}
                    aria-label="Page setup for {page.name}"
                    title="Page setup"
                  >
                    <IconDots size={18} />
                  </button>
                </div>
              </li>
            {/each}
          {/if}
        {/each}
      </ol>
      <div class="flex flex-col gap-2 sticky bottom-0 bg-base-1 pt-1">
        <button
          class="p-3 bg-base-2 rounded-xl flex flex-row gap-2 items-center justify-center border-2 border-content-1/15 hover:bg-overlay/30 transition-all active:scale-95 font-semibold"
          onclick={() => contentManager.addPage(contentManager.pages.length - 1)}
        >
          <IconPlus /> Add page
        </button>
        <button
          class="p-3 bg-base-2 rounded-xl flex flex-row gap-2 items-center justify-center border-2 border-content-1/15 hover:bg-overlay/30 transition-all active:scale-95"
          onclick={insertPdf}
        >
          <IconFileTypePdf /> Import PDF
        </button>
      </div>
    {:else}
      <p class="text-sm text-content-3 px-1 pb-2">
        New ink goes to the highlighted layer. Move Background or PDF layers up or down to change what sits on top.
      </p>
      <ol class="flex flex-col-reverse gap-2">
        {#each contentManager.layers as layer, i (layer.id)}
          {@const content = isContentLayer(layer)}
          {@const pattern = isPatternLayer(layer)}
          {@const pdf = isPdfLayer(layer)}
          {@const active = content && contentManager.activeLayer === i}
          <li
            class={[
              "rounded-xl border-2 flex flex-row items-center gap-0.5 p-1 transition-all",
              active ? "border-primary bg-primary/10" : "border-transparent bg-base-2",
            ]}
            use:contextMenu={() => ({ title: layer.name, items: layerMenu(layer, i) })}
          >
            {#if renaming === layer.id}
              <input
                class="flex-1 min-w-0 bg-base-3 rounded-lg px-2.5 h-9 focus:outline-none focus:ring-2 focus:ring-primary"
                value={layer.name}
                aria-label="Layer name"
                use:selectAll
                onblur={(e) => commitRename(i, layer, e.currentTarget.value)}
                onkeydown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    renaming = null;
                  }
                }}
              />
              <button
                type="button"
                class="{layerBtn} text-primary hover:text-primary"
                onmousedown={(e) => e.preventDefault()}
                onclick={(e) => {
                  const input = e.currentTarget.previousElementSibling as HTMLInputElement | null;
                  if (input) commitRename(i, layer, input.value);
                }}
                aria-label="Save layer name"
                title="Save"
              >
                <IconCheck size={18} />
              </button>
            {:else}
              <button
                class={layerBtn}
                onclick={() => contentManager.setLayerProps(i, { visible: !layer.visible })}
                aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                aria-pressed={!layer.visible}
                title={layer.visible ? "Hide" : "Show"}
              >
                {#if layer.visible}<IconEye size={18} />{:else}<IconEyeOff size={18} />{/if}
              </button>
              {#if content}
                <button
                  class={layerBtn}
                  onclick={() => contentManager.setLayerProps(i, { locked: !layer.locked })}
                  aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                  aria-pressed={layer.locked}
                  title={layer.locked ? "Unlock" : "Lock"}
                >
                  {#if layer.locked}<IconLock size={18} />{:else}<IconLockOpen size={18} />{/if}
                </button>
              {:else}
                <span
                  class="w-8 h-9 shrink-0 grid place-items-center text-content-3"
                  title={pattern ? "Page pattern layer" : "Imported PDF layer"}
                  aria-hidden="true"
                >
                  {#if pdf}<IconFileTypePdf size={18} />{:else}<IconGridDots size={18} />{/if}
                </span>
              {/if}
              <button
                class={[
                  "flex-1 min-w-0 h-9 px-1.5 text-left truncate rounded-lg text-sm font-medium",
                  !content && "text-content-2",
                ]}
                onclick={() => {
                  if (content) contentManager.activeLayer = i;
                }}
                ondblclick={() => startRename(layer.id)}
                aria-current={active}
                title="{layer.name} (double-click to rename)"
              >
                {layer.name}
              </button>
              <button
                class={layerBtn}
                onclick={() => startRename(layer.id)}
                aria-label="Rename {layer.name}"
                title="Rename layer"
              >
                <IconPencil size={16} />
              </button>
              <div class="flex flex-col">
                <button
                  class="w-7 h-4.5 grid place-items-center text-content-3 hover:text-content-1 disabled:opacity-30"
                  disabled={i === contentManager.layers.length - 1}
                  onclick={() => contentManager.moveLayer(i, i + 1)}
                  aria-label="Move {layer.name} up"
                  title="Move up"
                >
                  <IconChevronUp size={15} />
                </button>
                <button
                  class="w-7 h-4.5 grid place-items-center text-content-3 hover:text-content-1 disabled:opacity-30"
                  disabled={i === 0}
                  onclick={() => contentManager.moveLayer(i, i - 1)}
                  aria-label="Move {layer.name} down"
                  title="Move down"
                >
                  <IconChevronDown size={15} />
                </button>
              </div>
              {#if content}
                <button
                  class={layerBtn}
                  disabled={contentLayerCount <= 1}
                  onclick={() => contentManager.deleteLayer(i)}
                  aria-label="Delete {layer.name}"
                  title="Delete layer"
                >
                  <IconTrash size={17} />
                </button>
              {:else}
                <span class="w-8 h-9 shrink-0" aria-hidden="true"></span>
              {/if}
            {/if}
          </li>
        {/each}
      </ol>
      <button
        class="mt-3 w-full p-3 bg-base-2 rounded-xl flex flex-row gap-2 items-center justify-center border-2 border-content-1/15 hover:bg-overlay/30 transition-all active:scale-95 font-semibold"
        onclick={() => contentManager.addLayer()}
      >
        <IconPlus /> Add layer
      </button>
    {/if}
  </div>
</aside>
