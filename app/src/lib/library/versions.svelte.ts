import { saveTab } from "#lib/editor/handleSave.svelte.ts";
import { loadNotebooks } from "#lib/state/fsStore.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { commands, type NoteVersion } from "#lib/tauri/bindings.ts";

export { versionTime } from "./versionTime";

/*
 * Version history: earlier saves of a note, kept by the backend (see
 * `common::io::versions`): at most one per 10 minutes of editing, thinned
 * to one per hour for a day and one per day for 30 days.
 */

/** The notebook whose history dialog is open. */
export const versionHistory = $state<{ current?: { path: string; title: string } }>({});

export function showVersionHistory(path: string, title: string) {
  versionHistory.current = { path, title };
}

export function listVersions(path: string): Promise<NoteVersion[]> {
  return commands.listVersions(path);
}

/** Opens a version as a new notebook in the library; the note itself stays. */
export async function openVersionCopy(path: string, id: string) {
  const data = await commands.openVersionCopy(path, id);
  if (!data) return false;
  const { openNotes } = await import("#lib/util/notes.svelte.ts");
  openNotes([data], { promptExternal: false });
  await loadNotebooks();
  return true;
}

/**
 * Replaces the notebook with a version. If it is open, its tab is saved
 * and closed first (its file is rewritten underneath it) and opened again
 * afterwards. What it was before is kept as a version, so this can be
 * undone from the same list.
 */
export async function restoreVersion(path: string, id: string) {
  const index = tabManager.tabs.findIndex((t) => t.path === path);
  const tab = tabManager.tabs[index];
  if (tab) {
    if (tab.savePromise) await tab.savePromise;
    if (tab.unsaved && !(await saveTab(tab, { silent: true }))) return false;
    tabManager.remove(index, true);
  }

  const ok = await commands.restoreVersion(path, id);
  if (ok) popupManager.add({ type: "success", message: "Restored the earlier version." });
  if (tab) {
    const { openNotes } = await import("#lib/util/notes.svelte.ts");
    openNotes(await commands.openNotes([path]), { promptExternal: false });
  }
  await loadNotebooks();
  return ok;
}
