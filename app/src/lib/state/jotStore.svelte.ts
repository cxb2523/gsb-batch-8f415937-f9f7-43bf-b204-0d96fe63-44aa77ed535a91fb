import { emit } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { commands, type JotNote, type JotPageRef } from "#lib/tauri/bindings.ts";
import { Store } from "#lib/util/store.svelte.ts";

/*
 * Jot notes live in `data.json`, shared by every window. Each window keeps
 * a copy; a save tells the others, which reload, so one window never writes
 * a stale list over another's changes.
 */
const JOTS_CHANGED = "jot-notes-changed";

const cleaned = (list: JotNote[]) =>
  list.map((j) => ({ ...j, text: j.text.trim() })).filter((j) => j.text.length > 0);

class JotStore extends Store<JotNote[]> {
  #loaded = false;
  #loading?: Promise<void>;
  /** The list as last loaded or saved, so an unchanged list is not written. */
  #saved = "";

  /** Reloads when another window saved. */
  async listen(): Promise<() => void> {
    const win = getCurrentWebviewWindow();
    return win.listen<string>(JOTS_CHANGED, (e) => {
      if (e.payload !== win.label && this.#loaded) this.load(true);
    });
  }

  constructor() {
    super([]);
  }

  /** Loads jot notes from disk once (or reloads when `force` is true). */
  async load(force = false) {
    if (this.#loaded && !force) return;
    if (this.#loading) return this.#loading;
    this.#loading = (async () => {
      this.store = await commands.listJotNotes();
      this.#saved = JSON.stringify(cleaned(this.store));
      this.#loaded = true;
    })().finally(() => {
      this.#loading = undefined;
    });
    return this.#loading;
  }

  async add(text: string, opts?: { due_at?: number | null; page_ref?: JotPageRef | null }) {
    const trimmed = text.trim();
    if (!trimmed) return;
    await this.load();
    this.store.push({
      id: crypto.randomUUID(),
      text: trimmed,
      done: false,
      due_at: opts?.due_at ?? null,
      page_ref: opts?.page_ref ?? null,
    });
    await this.save();
  }

  async toggleDone(id: string) {
    await this.update(id, (j) => (j.done = !j.done));
  }

  /** Changes jot `id` and saves. */
  async update(id: string, change: (j: JotNote) => void) {
    const item = this.store.find((j) => j.id === id);
    if (!item) return;
    change(item);
    await this.save();
  }

  async remove(id: string) {
    this.store = this.store.filter((j) => j.id !== id);
    await this.save();
  }

  async clearCompleted() {
    this.store = this.store.filter((j) => !j.done);
    await this.save();
  }

  /** Open (unchecked) jot notes referencing a specific notebook page. */
  forPage(noteId: string, pageId: string, path?: string, pageNumber?: number): JotNote[] {
    return this.store.filter((j) => {
      if (j.done || !j.page_ref) return false;
      const r = j.page_ref;
      if (r.note_id && r.page_id) return r.note_id === noteId && r.page_id === pageId;
      if (r.path && path && pageNumber != null) return r.path === path && r.page_number === pageNumber;
      return false;
    });
  }

  async save() {
    if (!this.#loaded) return;
    const list = cleaned($state.snapshot(this.store) as JotNote[]);
    const json = JSON.stringify(list);
    if (json === this.#saved) return;
    this.#saved = json;
    await commands.setJotNotes(list);
    await emit(JOTS_CHANGED, getCurrentWebviewWindow().label);
  }
}

export const jotStore = new JotStore();
