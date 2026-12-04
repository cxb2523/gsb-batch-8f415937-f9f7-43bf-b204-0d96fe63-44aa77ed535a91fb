import type { File } from "#lib/tauri/bindings.ts";

/*
 * The file browser's order, view and drop rules. Pure, so they are tested.
 */

export type SortKey = "edited" | "name" | "created" | "custom";
export type BrowserView = "grid" | "list";

export const SORT_LABELS: Record<SortKey, string> = {
  edited: "Last edited",
  name: "Name",
  created: "Created",
  custom: "Custom order",
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Notebooks in a stable order: newest first for dates (ties by name), A–Z
 * for names ("Lecture 2" before "Lecture 10"), or a saved manual `order`
 * (paths not listed yet follow in last-edited order). Ties by path so a
 * folder never shows in an arbitrary order.
 */
export function sortFiles(files: File[], key: SortKey, customOrder?: readonly string[]): File[] {
  const byName = (a: File, b: File) => collator.compare(a.title, b.title) || a.path.localeCompare(b.path);
  const byNumber = (pick: (f: File) => string) => (a: File, b: File) =>
    Number(pick(b)) - Number(pick(a)) || byName(a, b);
  if (key === "custom") {
    const rank = new Map<string, number>();
    customOrder?.forEach((p, i) => {
      if (!rank.has(p)) rank.set(p, i);
    });
    const fallback = byNumber((f) => f.edited_at);
    return [...files].sort((a, b) => {
      const ra = rank.get(a.path);
      const rb = rank.get(b.path);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return fallback(a, b);
    });
  }
  const cmp = key === "name" ? byName : byNumber(key === "edited" ? (f) => f.edited_at : (f) => f.created_at);
  return [...files].sort(cmp);
}

/**
 * Moves the paths in `moving` (keeping their relative order in `current`)
 * to slot `targetIndex` (0..current.length, measured before removal).
 */
export function reorderPaths(current: readonly string[], moving: readonly string[], targetIndex: number): string[] {
  const set = new Set(moving);
  const picked = current.filter((p) => set.has(p));
  if (picked.length === 0) return [...current];
  const clamped = Math.max(0, Math.min(current.length, targetIndex));
  let insertAt = 0;
  for (let i = 0; i < clamped; i++) if (!set.has(current[i])) insertAt++;
  const rest = current.filter((p) => !set.has(p));
  rest.splice(insertAt, 0, ...picked);
  return rest;
}

/** Folders A–Z, numbers in order. */
export function sortFolderNames<T extends { name: string }>(folders: T[]): T[] {
  return [...folders].sort((a, b) => collator.compare(a.name, b.name));
}

/** The folder a path is in ("" for the top level). */
export function parentFolder(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/**
 * Where folder `from` goes when dropped on folder `onto` ("" = the top
 * level), or null when that is no move: onto itself, into its own
 * subfolder, or where it already is.
 */
export function folderDropPath(from: string, onto: string): string | null {
  if (onto === from || onto.startsWith(from + "/")) return null;
  if (parentFolder(from) === onto) return null;
  const name = from.slice(from.lastIndexOf("/") + 1);
  return onto ? `${onto}/${name}` : name;
}

/** Whether a notebook in `folder` (null = top level) moves when dropped on `onto`. */
export function notebookMoves(folder: string | null | undefined, onto: string): boolean {
  return (folder ?? "") !== onto;
}

export interface BrowserPrefs {
  sort: SortKey;
  view: BrowserView;
  /** The folder tree beside the grid (wide windows). */
  tree: boolean;
}

const KEY = "rednotes.browser.v1";
export const DEFAULT_PREFS: BrowserPrefs = { sort: "edited", view: "grid", tree: false };

/** How the browser was left on this device (a convenience: per webview). */
export function loadPrefs(): BrowserPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<BrowserPrefs> | null;
    if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFS };
    return {
      sort: raw.sort && raw.sort in SORT_LABELS ? raw.sort : DEFAULT_PREFS.sort,
      view: raw.view === "list" ? "list" : "grid",
      tree: raw.tree === true,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(p: BrowserPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Storage unavailable: the prefs are a convenience.
  }
}
