import type { File } from "#lib/tauri/bindings.ts";
import { fsStore } from "#lib/state/fsStore.svelte.ts";
import { moveNotebooks, renameFolder, setFolderOrder } from "./actions.svelte.ts";
import { folderDropPath, notebookMoves, reorderPaths } from "./browser";

/*
 * Dragging notebooks and folders in the file browser, with pointer events
 * (like the page overview) rather than HTML drag and drop: those work the
 * same for mouse, pen and touch, and Tauri's native file drop does not get
 * in the way. A mouse drags a card itself; a pen or finger drags it by its grip, so
 * swiping the dashboard still scrolls.
 *
 * Drop targets:
 * - Folder drop: elements with `data-drop-folder="<path>"` ("" is top level).
 *   Resting on a folder card (`data-spring`) opens it so notebooks can go
 *   several folders deep in one drag.
 * - Reorder (in Custom order): notebook cards/rows with `data-notebook-index`
 *   and `data-notebook-layout="grid" | "list"`.
 */

export type DragItem = { kind: "notebooks"; files: File[] } | { kind: "folder"; path: string };

export interface ReorderContext {
  folder: string;
  order: string[];
}

export interface ReorderTarget {
  folder: string;
  order: string[];
  index: number;
  bar: { x: number; y: number; w: number; h: number };
}

/** Pixels a mouse moves before a press becomes a drag (a click otherwise). */
const THRESHOLD = 6;
/** Resting on a folder card this long opens it. */
const SPRING_MS = 600;

class LibraryDrag {
  item = $state<DragItem>();
  x = $state(0);
  y = $state(0);
  /** The folder the item would be dropped into, if it may go there. */
  target = $state<string>();
  /** Where dragged notebooks would be placed in custom order, if hovering a card. */
  reorder = $state<ReorderTarget>();

  #reorderCtx: ReorderContext | undefined;
  #onDrop: (() => void) | undefined;
  #springTimer: ReturnType<typeof setTimeout> | undefined;
  #springOn: string | undefined;

  isDraggingNotebook(path: string): boolean {
    return this.item?.kind === "notebooks" && this.item.files.some((f) => f.path === path);
  }

  /** Whether `item` can be dropped onto `folder`. */
  accepts(item: DragItem, folder: string): boolean {
    return item.kind === "notebooks"
      ? item.files.some((f) => notebookMoves(f.folder, folder))
      : folderDropPath(item.path, folder) !== null;
  }

  start(item: DragItem, x: number, y: number, opts?: { reorder?: ReorderContext; onDrop?: () => void }) {
    this.item = item;
    this.#reorderCtx = opts?.reorder;
    this.#onDrop = opts?.onDrop;
    this.move(x, y);
  }

  move(x: number, y: number) {
    this.x = x;
    this.y = y;
    const item = this.item;
    if (!item) return;

    const hit = document.elementFromPoint(x, y);
    const folderEl = hit?.closest<HTMLElement>("[data-drop-folder]");
    if (folderEl) {
      const folder = folderEl.dataset.dropFolder;
      this.target = folder !== undefined && this.accepts(item, folder) ? folder : undefined;
      this.reorder = undefined;
      this.#spring(folder !== undefined && folderEl.dataset.spring !== undefined ? folder : undefined);
      return;
    }

    this.target = undefined;
    this.#spring(undefined);

    const ctx = this.#reorderCtx;
    // Only reorder while still viewing the folder where the drag started.
    if (item.kind === "notebooks" && ctx && fsStore.store.path === ctx.folder) {
      const card = hit?.closest<HTMLElement>("[data-notebook-index]");
      if (card) {
        const index = Number(card.dataset.notebookIndex);
        if (Number.isInteger(index) && index >= 0 && index < ctx.order.length) {
          const r = card.getBoundingClientRect();
          const list = card.dataset.notebookLayout === "list";
          const after = list ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
          const to = after ? index + 1 : index;
          const moving = item.files.map((f) => f.path);
          const next = reorderPaths(ctx.order, moving, to);
          const changed = next.some((p, i) => p !== ctx.order[i]);
          if (changed) {
            this.reorder = {
              folder: ctx.folder,
              order: ctx.order,
              index: to,
              bar: list
                ? { x: r.left, y: after ? r.bottom + 1 : r.top - 5, w: r.width, h: 4 }
                : { x: after ? r.right + 4 : r.left - 8, y: r.top, w: 4, h: r.height },
            };
            return;
          }
        }
      }
    }
    this.reorder = undefined;
  }

  #spring(folder: string | undefined) {
    if (folder === this.#springOn) return;
    clearTimeout(this.#springTimer);
    this.#springOn = folder;
    if (folder === undefined) return;
    this.#springTimer = setTimeout(() => {
      this.#springOn = undefined;
      fsStore.store.enterPath(folder);
    }, SPRING_MS);
  }

  async drop() {
    const item = this.item;
    const target = this.target;
    const reorder = this.reorder;
    const onDrop = this.#onDrop;
    this.cancel();
    if (!item) return;
    if (target !== undefined) {
      if (item.kind === "notebooks") await moveNotebooks(item.files, target || null);
      else {
        const to = folderDropPath(item.path, target);
        if (to) await renameFolder(item.path, to);
      }
      onDrop?.();
    } else if (reorder && item.kind === "notebooks") {
      const next = reorderPaths(
        reorder.order,
        item.files.map((f) => f.path),
        reorder.index,
      );
      await setFolderOrder(reorder.folder, next);
      onDrop?.();
    }
  }

  cancel() {
    clearTimeout(this.#springTimer);
    this.#springOn = undefined;
    this.#reorderCtx = undefined;
    this.#onDrop = undefined;
    this.item = undefined;
    this.target = undefined;
    this.reorder = undefined;
  }
}

export const libraryDrag = new LibraryDrag();

export interface DraggableOptions {
  item: () => DragItem;
  grip?: boolean;
  enabled?: boolean;
  reorder?: () => ReorderContext | undefined;
  onDrop?: () => void;
}

/**
 * Makes an element draggable as `item()`. `grip`: the element is a drag
 * handle, which any pointer drags at once; otherwise only a mouse drags
 * (after a few pixels, so a click stays a click).
 */
export function draggable(node: HTMLElement, opts: DraggableOptions) {
  let o = opts;
  let press: { id: number; x: number; y: number } | undefined;
  let suppressClick = false;

  const begin = (x: number, y: number) =>
    libraryDrag.start(o.item(), x, y, { reorder: o.reorder?.(), onDrop: o.onDrop });

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || o.enabled === false) return;
    if (!o.grip && e.pointerType !== "mouse") return;
    if (o.grip) {
      e.preventDefault();
      e.stopPropagation();
    }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    if (o.grip) begin(e.clientX, e.clientY);
  };

  const onMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    if (!libraryDrag.item) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= THRESHOLD) return;
      begin(e.clientX, e.clientY);
    }
    e.preventDefault();
    libraryDrag.move(e.clientX, e.clientY);
  };

  const end = () => {
    press = undefined;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
  };

  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const dragged = !!libraryDrag.item;
    end();
    if (!dragged) return;
    // The release ends in a click on the card; it must not also open it.
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    libraryDrag.drop();
  };

  const onCancel = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    end();
    libraryDrag.cancel();
  };

  const onClick = (e: MouseEvent) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  };

  node.addEventListener("pointerdown", onDown);
  node.addEventListener("click", onClick, true);
  return {
    update(next: DraggableOptions) {
      o = next;
    },
    destroy() {
      // Opening a folder mid-drag removes the card being dragged: its
      // window listeners stay until the drag ends.
      if (!libraryDrag.item) end();
      node.removeEventListener("pointerdown", onDown);
      node.removeEventListener("click", onClick, true);
    },
  };
}
