import { commands, type FileProblem, type LibraryEntry } from "#lib/tauri/bindings.ts";
import { FileSystemNavigator, isFolder } from "#lib/util/fileSystem.svelte.ts";
import { Store } from "#lib/util/store.svelte.ts";

export const fsStore = new Store<FileSystemNavigator>(
  new FileSystemNavigator({
    Folder: {
      content: [],
      name: "root",
    },
  }),
);

/**
 * The most recently opened or saved notebooks, newest first, library and
 * external files alike (kept in `data.json` by the backend).
 */
export const recentStore = new Store<LibraryEntry[]>([]);

/** Pinned notebooks, in the order they were pinned. */
export const pinnedStore = new Store<LibraryEntry[]>([]);

/** Custom notebook order per folder (folder path -> ordered file paths). */
export const folderOrdersStore = new Store<Record<string, string[]>>({});

/** Reloads the recent, pinned and custom-order lists. */
export async function loadLibraryLists() {
  const [recent, pinned, orders] = await Promise.all([
    commands.getRecentFiles(),
    commands.getPinnedFiles(),
    commands.getFolderOrders(),
  ]);
  recentStore.store = recent;
  pinnedStore.store = pinned;
  folderOrdersStore.store = Object.fromEntries(
    Object.entries(orders).filter((e): e is [string, string[]] => Array.isArray(e[1])),
  );
}

/** Note files in the notebooks folder that could not be read. */
export const problemsStore = new Store<FileProblem[]>([]);


let running: Promise<void> | undefined;
/** A scan queued behind the running one, shared by every call made meanwhile. */
let queued: Promise<void> | undefined;
let queuedGoTo: string | undefined;

/**
 * Re-indexes the notebooks folder: the browsable tree, the recent list and
 * the files that could not be read. Keeps the browser where it was when
 * possible.
 *
 * A call made while a scan runs cannot use that scan: it may have started
 * before the caller's change (a rename, a save). It waits for one more scan
 * instead, which all calls made meanwhile share.
 */
export function loadNotebooks(goTo?: string): Promise<void> {
  if (!running) {
    running = scan(goTo).finally(() => (running = undefined));
    return running;
  }
  queuedGoTo = goTo ?? queuedGoTo;
  // The running scan's own callers see its failure; this one still runs.
  queued ??= running.catch(() => {}).then(() => {
    const go = queuedGoTo;
    queued = queuedGoTo = undefined;
    return loadNotebooks(go);
  });
  return queued;
}

async function scan(goTo?: string) {
  const lists = loadLibraryLists();
  const notebooks = await commands.getNotebooks();
  await lists;
  if (!notebooks) return;

  if (isFolder(notebooks.root)) {
    const path = goTo ?? fsStore.store.path;
    const nav = new FileSystemNavigator(notebooks.root);
    if (path && nav.allFolders.includes(path)) nav.enterPath(path);
    fsStore.store = nav;
  }
  problemsStore.store = notebooks.problems;
}
