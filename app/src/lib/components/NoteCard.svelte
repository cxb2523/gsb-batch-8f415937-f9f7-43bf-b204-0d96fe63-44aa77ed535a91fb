<script lang="ts">
  import type { File } from "#lib/tauri/bindings.ts";
  import { IconCheck, IconDots, IconGripHorizontal, IconLoader2, IconNotebook, IconPin, IconPinFilled, IconX } from "@tabler/icons-svelte";
  import { contextMenu, contextMenuState } from "#lib/state/contextMenu.svelte.ts";
  import { notebookMenu } from "#lib/library/menus.ts";
  import { isPinned, opening, setPinned } from "#lib/library/actions.svelte.ts";
  import { draggable, libraryDrag, type DragItem, type ReorderContext } from "#lib/library/dragDrop.svelte.ts";

  /**
   * Right-click, long-press or the ⋯ button open the notebook's menu.
   *
   * A note as a little sheet of paper: its first page if the file carries a
   * preview (saved by this version onwards), otherwise a notebook icon.
   */
  let {
    file,
    onclick,
    external = false,
    onremove,
    canDrag = false,
    dragItem,
    reorder,
    onDrop,
    notebookIndex,
    selecting = false,
    selected = false,
  }: {
    file: File;
    onclick: (e: MouseEvent) => void;
    /** Outside the notebooks folder: a badge, and a shorter menu. */
    external?: boolean;
    /** Shown in Recent files: a × removes it from there. */
    onremove?: () => void;
    /** In the file browser: it can be dragged onto folders or reordered. */
    canDrag?: boolean;
    /** Override what dragging this card picks up (e.g. a multi-selection). */
    dragItem?: () => DragItem;
    /** Provided in Custom order to allow reordering cards within the folder. */
    reorder?: () => ReorderContext | undefined;
    onDrop?: () => void;
    /** Index in the current folder list, for custom-order drop targeting. */
    notebookIndex?: number;
    selecting?: boolean;
    selected?: boolean;
  } = $props();

  const item = () => dragItem?.() ?? { kind: "notebooks" as const, files: [file] };
  const dragged = $derived(libraryDrag.isDraggingNotebook(file.path));

  const menu = () => notebookMenu(file, { external, recent: !!onremove });
  const pinned = $derived(isPinned(file.path));
  /** Corner buttons: on hover/focus with a mouse, always on touch screens. */
  const corner =
    "absolute w-8 h-8 grid place-items-center rounded-lg bg-base-1/80 backdrop-blur-sm text-content-3 hover:text-content-1 shadow-sm transition-all opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 active:scale-90";

  const dateFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
</script>

<div
  class={["group relative min-w-0 rounded-xl transition-opacity", dragged && "opacity-40"]}
  data-notebook-index={notebookIndex}
  data-notebook-layout={notebookIndex !== undefined ? "grid" : undefined}
  use:contextMenu={menu}
  use:draggable={{ item, grip: false, enabled: canDrag, reorder, onDrop }}
>
  <button
    class={[
      "w-full flex flex-col gap-2 p-2 rounded-xl active:scale-95 transition-all text-left min-w-0 border-2",
      selected
        ? "border-primary bg-primary/15"
        : "border-transparent bg-base-3 hover:bg-overlay/30",
    ]}
    {onclick}
    aria-pressed={selecting ? selected : undefined}
    title={file.title}
  >
    <div
      class="relative w-full aspect-[3/4] rounded-lg overflow-hidden bg-base-1 grid place-items-center shadow-sm"
      aria-busy={opening.has(file.path)}
    >
      {#if opening.has(file.path)}
        <!-- Reading a big note can take a moment. -->
        <div class="absolute inset-0 grid place-items-center bg-base-3/60 backdrop-blur-[1px]">
          <IconLoader2 size={36} class="animate-spin text-primary" aria-label="Opening" />
        </div>
      {/if}
      {#if file.preview}
        <img
          src={file.preview}
          alt=""
          draggable="false"
          class="w-full h-full object-contain bg-base-1"
        />
      {:else}
        <IconNotebook size={36} class="text-primary/70" />
      {/if}
      {#if external}
        <span
          class="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-base-2/90 text-[0.65rem] font-semibold uppercase tracking-wide text-content-2"
          title="A file outside your library: not on Home or in search until you save it to the library"
        >
          External
        </span>
      {/if}
    </div>
    <div class="flex flex-col min-w-0 px-1 pr-8">
      <span class="font-semibold truncate">{file.title}</span>
      <span class="text-xs text-content-3 truncate">
        {dateFormat.format(new Date(Number(file.edited_at) * 1000))}
      </span>
      {#if file.tags.length}
        <span class="text-xs text-primary truncate" title={file.tags.join(", ")}>
          {file.tags.map((t) => `#${t}`).join(" ")}
        </span>
      {/if}
    </div>
  </button>
  <!-- Visible on hover/focus with a mouse, always on touch screens. -->
  <button
    class="absolute bottom-2 right-1 w-9 h-9 grid place-items-center rounded-lg text-content-3 hover:text-content-1 hover:bg-overlay/30 transition-all opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
    aria-label="More actions for {file.title}"
    title="More actions"
    onclick={(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const { items, title } = menu();
      contextMenuState.show(r.left, r.bottom + 4, items, title);
    }}
  >
    <IconDots size={20} />
  </button>
  <button
    class={[corner, "top-3 left-3", pinned && "opacity-100 text-primary"]}
    aria-label={pinned ? `Unpin ${file.title}` : `Pin ${file.title} to Home`}
    aria-pressed={pinned}
    title={pinned ? "Unpin" : "Pin to Home"}
    onclick={() => setPinned(file.path, !pinned)}
  >
    {#if pinned}<IconPinFilled size={16} />{:else}<IconPin size={16} />{/if}
  </button>
  {#if canDrag}
    <!-- A pen or finger drags by this grip; a mouse can drag the whole card. -->
    <button
      class={[corner, "top-3 left-1/2 -translate-x-1/2 touch-none cursor-grab"]}
      aria-label="Drag {file.title}"
      title="Drag to move or reorder"
      use:draggable={{ item, grip: true, enabled: true, reorder, onDrop }}
    >
      <IconGripHorizontal size={16} />
    </button>
  {/if}
  {#if selecting}
    <span
      class={[
        "absolute top-3 right-3 w-7 h-7 rounded-full grid place-items-center border-2 pointer-events-none",
        selected ? "bg-primary border-primary text-base-1" : "bg-base-1/80 border-content-1/40",
      ]}
    >
      {#if selected}<IconCheck size={16} stroke={3} />{/if}
    </span>
  {:else if onremove}
    <button
      class={[corner, "top-3 right-3"]}
      aria-label="Remove {file.title} from recent files"
      title="Remove from recent (the notebook stays)"
      onclick={onremove}
    >
      <IconX size={16} />
    </button>
  {/if}
</div>
