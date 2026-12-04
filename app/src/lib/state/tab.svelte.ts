import type { NoteData } from "#lib/tauri/bindings.ts";
import { HistoryManager } from "./historyManager.svelte";

/** What was saved: compared against the live state to decide "unsaved". */
export interface SaveToken {
  edits: number;
  content: number;
}

export class Tab {
  note = $state<NoteData>()!;
  path = $state<string>();
  /**
   * The file is outside the notebooks folder (opened from Downloads, a
   * drop, "Open with"): the editor offers to save it to the library.
   */
  external = $state(false);
  /** The "save to library" banner was closed for this tab. */
  externalDismissed = $state(false);
  /**
   * When set, this tab is a linked mirror of the same notebook owned by the
   * named window, which saves it (undo stays per window). Undefined means this
   * window owns the notebook.
   */
  linkedOwner = $state<string>();
  /** Window labels of linked mirrors currently viewing this owned notebook. */
  linkedMirrors = $state<string[]>([]);
  history = new HistoryManager();
  /** True while a save of this tab is in flight. */
  saving = $state(false);
  /** The currently running save promise, if any, so quit can await it. */
  savePromise?: Promise<boolean>;
  /**
   * The note's attachment session in the backend (see `assets.rs`): its
   * images are served at URLs containing it, and saves name it. A new note
   * gets a fresh id; the backend creates the session on first use.
   */
  readonly assets: string;
  /** Counts edits history does not track (title, folder). */
  #edits = $state(0);
  #savedEdits = $state(0);

  constructor(data: NoteData, path?: string, assets: string = crypto.randomUUID(), external = false) {
    this.note = data;
    this.path = path;
    this.assets = assets;
    this.external = external;
  }

  get isLinked() {
    return !!this.linkedOwner || this.linkedMirrors.length > 0;
  }

  /** Opened from an exported file (`open_embedded_note`) or imported: in no file at all yet. */
  get unfiled() {
    return this.external && !this.path;
  }

  get unsaved() {
    if (this.linkedOwner) return false;
    // Closing it would lose it, edited or not.
    if (this.unfiled) return true;
    return this.#edits !== this.#savedEdits || this.history.isDirty;
  }

  /** Changes whenever anything that gets saved changes. Autosave watches it. */
  get version() {
    if (this.linkedOwner) return "linked";
    return `${this.#edits}:${this.history.contentId}`;
  }

  markEdited() {
    this.#edits++;
  }

  /**
   * Take this *before* an async save starts, and pass it to `markSaved` when
   * the save finishes. Edits made while the file was being written then stay
   * unsaved instead of being silently marked as saved.
   */
  saveToken(): SaveToken {
    return { edits: this.#edits, content: this.history.contentId };
  }

  markSaved(token: SaveToken = this.saveToken()) {
    this.#savedEdits = token.edits;
    this.history.markSaved(token.content);
  }
}
