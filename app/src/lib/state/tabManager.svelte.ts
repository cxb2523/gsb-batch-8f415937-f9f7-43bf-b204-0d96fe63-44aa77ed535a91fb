import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import { cropDialog } from "#lib/editor/state/cropDialog.svelte.ts";
import { commands, type NoteData } from "#lib/tauri/bindings.ts";
import { contentManager } from "./contentManager.svelte";
import { EMPTY_NOTE } from "./defaultsStore.svelte";
import { overlayManager } from "./overlayManager.svelte";
import { popupManager } from "./popupManager.svelte";
import { Tab } from "./tab.svelte";
import { linkedNotes } from "./linkedNotes.svelte";

class TabManager {
  #tabs = $state<Tab[]>([]);
  #activeTab = $state(-1);
  /** Files of recently closed tabs, newest last, for Ctrl+Shift+T. */
  recentlyClosed: string[] = [];

  /** `assets` is the attachment session of a note opened from a file. Returns the new tab, or undefined if it was already open. */
  add(
    noteData: NoteData,
    setActive: boolean = false,
    path?: string,
    assets?: string,
    external = false,
    linkedOwner?: string,
  ): Tab | undefined {
    const tabByID = this.#tabs.findIndex(
      (t) => t.note.meta.id === noteData.meta.id,
    );

    if (tabByID !== -1) {
      // The open tab keeps its own session; this one is not needed (unless shared with a linked owner).
      if (assets && !linkedOwner) commands.closeAssetSession(assets);
      if (setActive) {
        this.activeTab = tabByID;
        goto(resolve("/edit/[id]", { id: noteData.meta.id }));
        popupManager.add({
          type: "info",
          message: `The notebook "${noteData.meta.title}" is already opened.`,
        });
      }
      return undefined;
    }

    const tab = new Tab(noteData, path, assets, external);
    tab.linkedOwner = linkedOwner;
    linkedNotes.attachTab(tab);
    const l = this.#tabs.push(tab);
    if (path && !linkedOwner) commands.registerOpenFile(path, noteData.meta.id);

    if (setActive) {
      this.activeTab = l - 1;
      goto(resolve("/edit/[id]", { id: noteData.meta.id }));
    }
    return tab;
  }

  remove(index: number, force = false) {
    if (this.#tabs[index]?.unsaved && !force) {
      overlayManager.setOpen(`unsaved-${index}`);
      return;
    }

    const wasActive = index === this.#activeTab;
    if (index < this.#activeTab) {
      this.#activeTab--;
    }

    const [closed] = this.#tabs.splice(index, 1);
    if (closed) void release(closed);
    if (closed?.path && !closed.linkedOwner) {
      this.recentlyClosed = [...this.recentlyClosed.filter((p) => p !== closed.path), closed.path].slice(-10);
    }

    if (wasActive) {
      const newIndex = Math.min(index, this.#tabs.length - 1);
      this.#activeTab = newIndex;
      // Show the tab now active, or the address stays at the closed note's.
      const next = this.#tabs[newIndex];
      if (next) goto(resolve("/edit/[id]", { id: next.note.meta.id }));
    }

    if (this.#activeTab === -1) goto(resolve("/(dashboard)"));
  }

  get activeTab() {
    return this.#activeTab;
  }

  set activeTab(tabIndex: number) {
    if (tabIndex === -1 || (tabIndex < this.#tabs.length && tabIndex >= 0)) {
      this.#activeTab = tabIndex;
    }
  }

  /** Mark the active tab as edited */
  setEdited() {
    const tab = this.#tabs[this.#activeTab];
    if (!tab) return;
    tab.markEdited();
    contentManager.updateEditDate();
  }

  /** Undo and redo wait while cropping: the dialog applies its crop to the
   *  page or selection it opened with, which undo could change under it. */
  undo() {
    if (cropDialog.current) return;
    this.tab?.history.undo();
  }

  redo() {
    if (cropDialog.current) return;
    this.tab?.history.redo();
  }

  transact(label: string, fn: () => void) {
    const history = this.tab?.history;

    if (history) history.transact(label, fn);
    else fn();
  }

  get tabs() {
    return this.#tabs;
  }

  /** Gets the entire active tab data */
  get tab(): Tab {
    return this.#tabs[this.#activeTab];
  }

  /** Gets the note of the active tab */
  get note() {
    return this.#tabs[this.#activeTab]?.note ?? EMPTY_NOTE;
  }

  set currentPath(path: string) {
    this.#tabs[this.#activeTab].path = path;
  }
}

/**
 * What a closed tab held outside this window: its file's registration, its
 * place in a linked group (an owner hands over to a mirror) and its
 * attachment session, unless a linked window still uses that.
 */
export async function release(tab: Tab) {
  if (tab.path && !tab.linkedOwner) await commands.unregisterOpenFile(tab.path);
  const stillOpenElsewhere = await commands.leaveLinkedNote(tab.note.meta.id);
  if (!stillOpenElsewhere) await commands.closeAssetSession(tab.assets);
}

/**
 * Closes this window (the app, if it is the last editor window). Another
 * window keeps running, so the tabs let go of what they held first.
 */
export async function closeWindow() {
  await Promise.all(tabManager.tabs.map((t) => release(t).catch(() => {})));
  await commands.quit();
}

export const tabManager = new TabManager();
