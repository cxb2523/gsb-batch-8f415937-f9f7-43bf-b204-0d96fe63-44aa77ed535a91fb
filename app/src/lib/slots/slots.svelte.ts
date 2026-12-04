import type { CommandIcon } from "#lib/commands/registry.svelte.ts";
import { withItem, type SlotItem } from "./order.ts";

/** A text value, or a getter for one that changes with app state. */
export type Live<T> = T | (() => T);

export function live<T>(v: Live<T>): T {
  return typeof v === "function" ? (v as () => T)() : v;
}

/**
 * A place in the host UI that renders whatever is registered into it, so
 * built-ins and (later) plugins add buttons the same way. Registering an id
 * again replaces the earlier item.
 */
export class Slot<T extends SlotItem> {
  // Raw: the list is only ever replaced, and disposers compare by identity.
  #items = $state.raw<T[]>([]);

  get items(): readonly T[] {
    return this.#items;
  }

  register(item: T): () => void {
    this.#items = withItem(this.#items, item);
    return () => {
      this.#items = this.#items.filter((i) => i !== item);
    };
  }

  registerMany(items: T[]): () => void {
    const disposers = items.map((i) => this.register(i));
    return () => {
      for (const dispose of disposers) dispose();
    };
  }
}

export interface SidebarItem extends SlotItem {
  label: string;
  icon: CommandIcon;
  /** Tooltip; defaults to the label. */
  title?: string;
  /** Pinned to the bottom of the sidebar, above "Collapse". */
  bottom?: boolean;
  /** Drawn in the destructive colour, for items that only show when something is wrong. */
  alert?: boolean;
  visible?: () => boolean;
  /** A count badge, or null for none. */
  badge?: () => { count: number; tone: "destructive" | "warning" } | null;
  run: () => unknown;
}

/** Dashboard sidebar (`(dashboard)/+layout.svelte`). */
export const sidebarItems = new Slot<SidebarItem>();

export interface ToolbarItem extends SlotItem {
  label: string;
  icon: CommandIcon;
  /** Tooltip; defaults to the label. */
  title?: Live<string>;
  /** A toggle: drawn on while this returns true. */
  active?: () => boolean;
  disabled?: () => boolean;
  run: () => unknown;
}

/** Action buttons in the editor's main bar (`Toolbar.svelte`), after the tools. */
export const toolbarItems = new Slot<ToolbarItem>();
