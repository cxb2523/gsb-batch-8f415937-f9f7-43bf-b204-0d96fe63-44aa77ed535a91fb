import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { SvelteSet } from "svelte/reactivity";
import { LINKED_NEW_NOTE, saveTab } from "#lib/editor/handleSave.svelte.ts";
import { folderOrdersStore, fsStore, loadLibraryLists, loadNotebooks, pinnedStore } from "#lib/state/fsStore.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import type { Tab } from "#lib/state/tab.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { commands, type File, type NoteData } from "#lib/tauri/bindings.ts";
import { notePreview } from "#lib/editor/render/page.ts";
import { sessionAssets } from "#lib/editor/assets.ts";
import { rebaseFolder } from "#lib/util/fileSystem.svelte.ts";
import { normalizeTags } from "./tags";
import { shareCopy, type ShareOptions } from "./share";

/*
 * Notebook management from the dashboard. A notebook that is open in a tab
 * is changed in the tab and saved from there; writing the file directly
 * would be overwritten by the tab's next save.
 */

/** Which dialog is open: rename / move notebooks, or rename a folder. */
export const libraryDialog = $state<{
  current?:
    | { kind: "rename"; file: File }
    | { kind: "move"; files: File[] }
    | { kind: "tags"; file: File }
    | { kind: "renameFolder"; folder: string }
    | { kind: "saveToLibrary"; tab: Tab }
    | { kind: "share"; tab: Tab };
}>({});

const openTab = (path: string) => tabManager.tabs.find((t) => t.path === path);

async function viaTab(tab: Tab, change: () => void) {
  change();
  tab.markEdited();
  return saveTab(tab, { silent: true });
}

/** Notebooks being read from disk, by path; their cards show a spinner. */
export const opening = new SvelteSet<string>();

export async function openNotebook(file: File, opts?: { promptExternal?: boolean }) {
  // A second tap while a big note loads would open it twice.
  if (opening.has(file.path)) return;
  if (await commands.focusFileWindow(file.path)) return;
  opening.add(file.path);
  try {
    const { openNotes } = await import("#lib/util/notes.svelte.ts");
    openNotes(await commands.openNotes([file.path]), opts);
  } finally {
    opening.delete(file.path);
  }
}

export async function renameNotebook(file: File, title: string) {
  title = title.trim();
  if (!title || title === file.title) return;
  const tab = openTab(file.path);
  const ok = tab
    ? await viaTab(tab, () => (tab.note.meta.title = title))
    : await commands.renameNote(file.path, title);
  if (ok) await loadNotebooks();
}

export async function moveNotebook(file: File, folder: string | null) {
  await moveNotebooks([file], folder);
}

/** Moves one or several notebooks to `folder` (`null` = top level). */
export async function moveNotebooks(files: File[], folder: string | null) {
  const target = folder || null;
  const toMove = files.filter((f) => (f.folder ?? null) !== target);
  if (toMove.length === 0) return;
  let moved = 0;
  for (const file of toMove) {
    const tab = openTab(file.path);
    const ok = tab
      ? await viaTab(tab, () => (tab.note.meta.folder = target))
      : await commands.moveNote(file.path, target);
    if (ok) moved++;
  }
  if (moved > 0) {
    const where = target ?? "the top level";
    popupManager.add({
      type: "success",
      message:
        moved === 1 && toMove.length === 1
          ? `Moved "${toMove[0].title}" to ${where}.`
          : `Moved ${moved} notebook${moved === 1 ? "" : "s"} to ${where}.`,
    });
    await loadNotebooks();
  }
}

/** Persists a folder's custom notebook order in `data.json`. */
export async function setFolderOrder(folder: string, paths: string[]) {
  const next = { ...folderOrdersStore.store };
  if (paths.length === 0) delete next[folder];
  else next[folder] = paths;
  folderOrdersStore.store = next;
  await commands.setFolderOrder(folder, paths);
}

/** Replaces a notebook's tags; an open one is changed in its tab. */
export async function setNotebookTags(file: File, tags: string[]) {
  const next = normalizeTags(tags);
  if (next.length === file.tags.length && next.every((t, i) => t === file.tags[i])) return;
  const tab = openTab(file.path);
  const ok = tab
    ? await viaTab(tab, () => (tab.note.meta.tags = next))
    : await commands.setNoteTags(file.path, next);
  if (ok) await loadNotebooks();
}

export async function duplicateNotebook(file: File) {
  // Duplicate what is on screen, not an older saved version.
  const tab = openTab(file.path);
  if (tab?.unsaved) await saveTab(tab, { silent: true });

  if (await commands.duplicateNote(file.path)) {
    popupManager.add({ type: "success", message: `Duplicated "${file.title}".` });
    await loadNotebooks();
  }
}

// --------------------------------------------------- pinned and recent

/** Whether the notebook at `path` is pinned. */
export function isPinned(path: string) {
  return pinnedStore.store.some((e) => e.file.path === path);
}

/** Pins or unpins a notebook (stored in `data.json`, not in the file). */
export async function setPinned(path: string, pinned: boolean) {
  await commands.setPinnedFile(path, pinned);
  await loadLibraryLists();
}

/** Drops a notebook from Recent files; the notebook itself stays. */
export async function removeRecent(path: string) {
  await commands.removeRecentFile(path);
  await loadLibraryLists();
}

export async function clearRecent() {
  await commands.clearRecentFiles();
  await loadLibraryLists();
}

// ------------------------------------------- external files and sharing

/**
 * Opens a notebook (or finds its tab) and then a dialog about it: what
 * "Save to library…" and "Share .rnpf…" do from a card, since both work on
 * the note as it is open.
 */
export async function openForDialog(file: File, kind: "saveToLibrary" | "share") {
  let tab = openTab(file.path);
  if (!tab) {
    await openNotebook(file, { promptExternal: false });
    tab = openTab(file.path);
  }
  if (tab) libraryDialog.current = { kind, tab };
}

/**
 * "Save to library…": the open external note becomes a library note, saved
 * into the notebooks folder under a fresh id (an imported copy can never
 * overwrite a note that has the same id). The original file is left as it
 * is; the tab continues with the library copy.
 */
export async function saveToLibrary(
  tab: Tab,
  { title, folder, tags }: { title: string; folder: string | null; tags: string[] },
) {
  // It becomes a new note (new id), which the linked windows would not follow.
  if (tab.isLinked) {
    popupManager.add({ type: "warning", message: LINKED_NEW_NOTE });
    return false;
  }
  if (tab.savePromise) await tab.savePromise;
  const before = { meta: $state.snapshot(tab.note.meta), path: tab.path };
  tab.note.meta.id = crypto.randomUUID();
  tab.note.meta.title = title.trim() || before.meta.title;
  tab.note.meta.folder = folder;
  tab.note.meta.tags = normalizeTags(tags);
  tab.path = undefined;
  tab.markEdited();
  if (await saveTab(tab, { silent: true })) {
    tab.external = false;
    popupManager.add({ type: "success", message: `Saved "${tab.note.meta.title}" to your library.` });
    await loadNotebooks(tab.note.meta.folder ?? "");
    return true;
  }
  tab.note.meta = before.meta;
  tab.path = before.path;
  return false;
}

/** "Share .rnpf…": asks where, then writes the clean copy. */
export async function shareNotebook(tab: Tab, o: ShareOptions) {
  const note = $state.snapshot(tab.note) as NoteData;
  const fresh = (await commands.newNote()).state;
  const now = String(Math.floor(Date.now() / 1000));
  const copy = shareCopy(note, o, fresh, now);
  if (copy.content.pages.length === 0) {
    popupManager.add({ type: "warning", message: "Pick at least one page to share." });
    return false;
  }
  const preview = await notePreview(copy, sessionAssets(tab.assets));
  const name = `${copy.meta.title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Notebook"}.rnpf`;
  const path = await commands.shareNote(tab.assets, copy, preview, name);
  if (path)
    popupManager.add({
      type: "success",
      message: `Shared copy saved to ${path}`,
      action: {
        label: "Reveal in folder",
        onClick: async () => {
          try {
            await revealItemInDir(path);
          } catch (e) {
            popupManager.add({ type: "destructive", message: `Could not show the file: ${e}` });
          }
        },
      },
    });
  return !!path;
}

export async function revealNotebook(file: File) {
  try {
    await revealItemInDir(file.path);
  } catch (e) {
    popupManager.add({ type: "destructive", message: `Could not show the file: ${e}` });
  }
}

/** Moves a notebook to the system trash, closing its tab first. */
export async function trashNotebook(file: File) {
  const index = tabManager.tabs.findIndex((t) => t.path === file.path);
  if (index !== -1) {
    if (tabManager.tabs[index].unsaved) {
      popupManager.add({
        type: "warning",
        message: `"${file.title}" is open with unsaved changes. Save or close it first.`,
      });
      return;
    }
    tabManager.remove(index, true);
  }

  if (await commands.trashNoteFile(file.path)) {
    popupManager.add({ type: "success", message: `Moved "${file.title}" to the trash.` });
    await loadNotebooks();
  }
}

/**
 * Renames a folder (or moves it, e.g. "Uni" -> "School/Uni"): every notebook
 * in it or below gets the new path. Open notebooks are updated in their tabs.
 */
export async function renameFolder(from: string, to: string) {
  const skip: string[] = [];
  for (const tab of tabManager.tabs) {
    const next = tab.note.meta.folder && rebaseFolder(tab.note.meta.folder, from, to);
    if (!next) continue;
    if (tab.path) {
      skip.push(tab.path);
      await viaTab(tab, () => (tab.note.meta.folder = next));
    } else {
      tab.note.meta.folder = next;
      tab.markEdited();
    }
  }

  const moved = (await commands.renameFolder(from, to, skip)) + skip.length;
  popupManager.add({
    type: "success",
    message: `Renamed "${from}" to "${to}" (${moved} notebook${moved === 1 ? "" : "s"}).`,
  });
  // Stay where you were; if that was inside the renamed folder, follow it.
  const here = fsStore.store.path;
  await loadNotebooks(rebaseFolder(here, from, to) ?? here);
}
