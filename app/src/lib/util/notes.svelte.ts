import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { libraryDialog } from "#lib/library/actions.svelte.ts";
import type { Tab } from "#lib/state/tab.svelte.ts";
import { commands, type JotPageRef, type OpenData } from "#lib/tauri/bindings.ts";

/** A new notebook, in `folder` if given (the file browser's "New notebook here"). */
export async function newNote(folder?: string | null) {
  const noteData = await commands.newNote();
  if (folder) noteData.meta.folder = folder;
  tabManager.add(noteData, true);
}

export function openNotes(files?: OpenData[], opts?: { promptExternal?: boolean }) {
  if (!files?.length) return;
  // As when switching tabs: the open tab's selection and text box end here,
  // or the selection stayed drawn over the new tab.
  textEditor.commit();
  lassoManager.reset();
  const added: Tab[] = [];
  files.forEach(({ note_data: d, path, assets, is_external }, i, a) => {
    const tab = tabManager.add(d, i === a.length - 1, path || undefined, assets, is_external);
    if (tab) added.push(tab);
    if (i === a.length - 1) goto(resolve("/edit/[id]", { id: d.meta.id }));
  });
  if (opts?.promptExternal !== false && settingsStore.store.prompt_save_external && !libraryDialog.current) {
    const external = [...added].reverse().find((t) => t.external);
    if (external) libraryDialog.current = { kind: "saveToLibrary", tab: external };
  }
}

/** Shows tab `i` (as clicking it in the tab bar does). */
export function switchTab(i: number) {
  const tab = tabManager.tabs[i];
  if (!tab) return;
  textEditor.commit();
  lassoManager.reset();
  tabManager.activeTab = i;
  goto(resolve("/edit/[id]", { id: tab.note.meta.id }));
}

/** The next (or previous) tab, wrapping around. */
export function cycleTab(step: 1 | -1) {
  const n = tabManager.tabs.length;
  if (n === 0) return;
  const from = tabManager.activeTab === -1 ? (step > 0 ? -1 : 0) : tabManager.activeTab;
  switchTab((from + step + n) % n);
}

/** Opens the most recently closed notebook again, if it still opens. */
export async function reopenClosedTab() {
  const path = tabManager.recentlyClosed.pop();
  if (path) openNotes(await commands.openNotes([path]));
}

/** Opens the notebook at `path` (or its tab, if open) at page `page`. */
export async function openAtPage(path: string, page?: number | null) {
  const open = tabManager.tabs.findIndex((t) => t.path === path);
  if (open !== -1) switchTab(open);
  else {
    if (await commands.focusFileWindow(path)) return;
    openNotes(await commands.openNotes([path]));
  }
  if (page != null && tabManager.tab?.path === path) contentManager.currentPage = page;
}

/** Opens the notebook referenced by a jot note and jumps to its `page_id` (falling back to `page_number`). */
export async function openJotRef(ref: JotPageRef) {
  const open = tabManager.tabs.findIndex(
    (t) => (ref.path && t.path === ref.path) || (ref.note_id && t.note.meta.id === ref.note_id),
  );
  if (open !== -1) {
    switchTab(open);
  } else if (ref.path) {
    if (await commands.focusFileWindow(ref.path)) return;
    openNotes(await commands.openNotes([ref.path]));
  } else {
    return;
  }
  const tab = tabManager.tab;
  if (!tab) return;
  const pages = tab.note.content.pages;
  const byId = pages.findIndex((p) => p.id === ref.page_id);
  if (byId !== -1) {
    contentManager.currentPage = byId;
  } else if (pages.length > 0) {
    contentManager.currentPage = Math.max(0, Math.min(pages.length - 1, ref.page_number - 1));
  }
}
