import { popupManager } from "#lib/state/popupManager.svelte.ts";
import type { Tab } from "#lib/state/tab.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { linkedNotes } from "#lib/state/linkedNotes.svelte.ts";

/** Why Save As and "Save to library" wait until a note is open in one window only. */
export const LINKED_NEW_NOTE = "Close this notebook's other windows first: this saves it as a new notebook.";
import { commands, type NoteData } from "#lib/tauri/bindings.ts";
import { sessionAssets } from "./assets.ts";
import { notePreview } from "./render/page";
import { snapshotNote } from "./plain.svelte";

/*
 * A save sends the note without attachments: those live in the backend (the
 * note's file or its cache, under the tab's session) and are written from
 * there.
 */

/** The last preview of each tab, and what its first page was then. */
const previews = new WeakMap<Tab, { key: unknown[]; image: Promise<string | null>; at: number }>();

/**
 * An autosave keeps a preview up to this old (ms) even if the first page
 * changed since: encoding one blocks the UI for a third of a second on a
 * busy page, and it only feeds the file browser's thumbnail. Explicit
 * saves, closing and quitting always draw a fresh one.
 */
const QUICK_PREVIEW_MAX_AGE = 60_000;

/*
 * What the first page is drawn from, by identity: pages, layer lists and
 * block arrays are replaced, never edited in place, when they change.
 */
function previewKey(tab: Tab): unknown[] {
  const page = tab.note.content.pages[0];
  if (!page) return [];
  return [page, page.layers, ...page.layers.flatMap((l) => [l.blocks, l.visible])];
}

/**
 * The first-page preview, rendered with the tab's attachments; the last one
 * again while the first page is unchanged (or, with `quick`, recent).
 */
function preview(tab: Tab, note: NoteData, quick: boolean) {
  const key = previewKey(tab);
  const last = previews.get(tab);
  if (last && last.key.length === key.length && last.key.every((k, i) => k === key[i])) return last.image;
  if (last && quick && Date.now() - last.at < QUICK_PREVIEW_MAX_AGE) return last.image;
  const image = notePreview(note, sessionAssets(tab.assets));
  previews.set(tab, { key, image, at: Date.now() });
  return image;
}

/**
 * Saves a tab to its file, or into app storage if it has none yet.
 * `silent` skips the success toast (autosave). `quick` (autosave) may keep a
 * slightly older preview (see `QUICK_PREVIEW_MAX_AGE`). Errors are always
 * reported by the backend. Returns whether the save succeeded.
 */
export async function saveTab(tab: Tab, { silent = false, quick = false } = {}): Promise<boolean> {
  if (tab.linkedOwner) {
    linkedNotes.requestOwnerSave(tab);
    return true;
  }
  if (tab.saving) return false;
  tab.saving = true;

  const work = (async () => {
    try {
      const token = tab.saveToken();
      const note = snapshotNote(tab.note);
      const image = await preview(tab, note, quick);

      let ok: boolean;
      if (tab.path) {
        ok = await commands.saveNote(tab.assets, note, tab.path, image);
      } else {
        const path = await commands.saveNoteToStorage(tab.assets, note, image);
        if (path) {
          tab.path = path;
          tab.external = false;
          commands.registerOpenFile(path, tab.note.meta.id);
        }
        ok = !!path;
      }

      if (ok) {
        tab.markSaved(token);
        linkedNotes.notifySaved(tab);
        if (!silent)
          popupManager.add({ message: "Note saved successfully!", type: "success" });
      }
      return ok;
    } finally {
      tab.saving = false;
      tab.savePromise = undefined;
    }
  })();

  tab.savePromise = work;
  return work;
}

export async function handleSave(saveAs: boolean) {
  const tab = tabManager.tab;
  if (!tab) return;

  if (!saveAs) {
    await saveTab(tab);
    return;
  }

  // Save As makes a new note (new id), which the linked windows would not follow.
  if (tab.isLinked) {
    popupManager.add({ type: "warning", message: LINKED_NEW_NOTE });
    return;
  }

  // Saves run concurrently in the backend; never two of one tab at once, or
  // an autosave could land after Save As, in the old file.
  if (tab.saving) return;
  tab.saving = true;
  const work = (async () => {
    try {
      const lastId = $state.snapshot(tab.note.meta.id);
      // Save As: the new file is a new note and needs its own id.
      const id = tab.path ? crypto.randomUUID() : lastId;
      tab.note.meta.id = id;

      const token = tab.saveToken();
      const note = snapshotNote(tab.note);
      const path = await commands.saveNoteDialog(tab.assets, note, await preview(tab, note, false));

      if (path) {
        const oldPath = tab.path;
        if (oldPath && oldPath !== path) commands.unregisterOpenFile(oldPath);
        tab.path = path;
        commands.registerOpenFile(path, tab.note.meta.id);
        tab.external = !(await commands.isLibraryNote(path));
        tab.markSaved(token);
        linkedNotes.notifySaved(tab);
        return true;
      } else {
        // Revert ID, no saving since cancelled or error occurred
        tab.note.meta.id = lastId;
        return false;
      }
    } finally {
      tab.saving = false;
      tab.savePromise = undefined;
    }
  })();
  tab.savePromise = work;
  await work;
}
