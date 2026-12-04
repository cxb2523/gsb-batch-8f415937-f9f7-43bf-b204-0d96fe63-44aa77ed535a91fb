import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { snapshotNote } from "#lib/editor/plain.svelte.ts";
import { saveTab } from "#lib/editor/handleSave.svelte.ts";
import type { Layer, NoteData, Page } from "#lib/tauri/bindings.ts";
import { commands } from "#lib/tauri/bindings.ts";
import { popupManager } from "./popupManager.svelte";
import type { HistoryChange } from "./historyManager.svelte";
import { applyLayerDiff, type LayerDiff } from "./layerDiff";
import type { Tab } from "./tab.svelte";
import { tabManager } from "./tabManager.svelte";

/*
 * The same notebook in several windows ("Duplicate in new window").
 *
 * One window owns the note: it saves it and its file is registered to it.
 * The others are mirrors with their own page, zoom and pan, sharing the
 * owner's attachment session. Every window keeps its own undo history, so
 * undo takes back what was done in that window. Edits travel as block-level
 * diffs (`layerDiff.ts`), never as whole layers, so two windows drawing on
 * the same layer at once both keep their strokes, and undo in one leaves
 * the other's alone. Mirrors send their edits to the owner, which relays
 * them to the other mirrors. If the owner closes, Rust promotes a mirror.
 */

const NOTE_SYNC_EVENT = "note-sync";
const LINK_LIFECYCLE_EVENT = "note-link-lifecycle";

type LinkLifecyclePayload =
  | { kind: "mirrorReady"; note_id: string; mirror: string }
  | { kind: "mirrorLeft"; note_id: string; mirror: string }
  | { kind: "promoted"; note_id: string; mirrors: string[] }
  | { kind: "ownerChanged"; note_id: string; owner: string };

type ChangeMessage = {
  kind: "change";
  noteId: string;
  sender: string;
  pageId: string;
  layers: LayerDiff[];
  pages?: Page[];
};

type SyncMessage =
  | {
      kind: "init";
      noteId: string;
      owner: string;
      note: NoteData;
      path?: string;
      assets: string;
      external: boolean;
    }
  | ChangeMessage
  | { kind: "save"; noteId: string; sender: string }
  | { kind: "saved"; noteId: string; path?: string; external: boolean; ok: boolean; requestedBy?: string };

const myLabel = () => getCurrentWebviewWindow().label;
const send = (to: string, msg: SyncMessage) => emitTo(to, NOTE_SYNC_EVENT, msg).catch(() => {});

class LinkedNotesManager {
  #listening = false;
  /** Notes this window (a mirror) changed or received changes for since the owner last saved. */
  #dirtySinceSaved = new Set<string>();

  async init(): Promise<() => void> {
    if (this.#listening) return () => {};
    this.#listening = true;

    // Window-scoped: a plain `listen` also hears what is sent to other windows.
    const win = getCurrentWebviewWindow();
    const u1 = await win.listen<LinkLifecyclePayload>(LINK_LIFECYCLE_EVENT, (e) => this.#lifecycle(e.payload));
    const u2 = await win.listen<SyncMessage>(NOTE_SYNC_EVENT, (e) => this.#sync(e.payload));

    return () => {
      u1();
      u2();
      this.#listening = false;
    };
  }

  /** Sends a tab's own edits, undos and redos to the other windows. */
  attachTab(tab: Tab) {
    tab.history.onCommit = (change) => this.#onLocalChange(tab, change);
  }

  /** Opens a linked second window viewing and editing the same notebook. */
  async duplicateInNewWindow(tab: Tab) {
    // From a mirror too: Rust knows the real owner by note id.
    const label = await commands.openLinkedWindow(tab.note.meta.id, tab.path ?? null);
    if (!label) popupManager.add({ type: "destructive", message: "Could not open a linked window." });
  }

  /** Tells the mirrors that the owner saved (and where, after a first save or Save As). */
  notifySaved(tab: Tab, ok = true, requestedBy?: string) {
    const msg: SyncMessage = {
      kind: "saved",
      noteId: tab.note.meta.id,
      path: tab.path,
      external: tab.external,
      ok,
      requestedBy,
    };
    for (const mirror of tab.linkedMirrors) send(mirror, msg);
  }

  /** A mirror's save (Ctrl+S, autosave never runs there) asks the owner. */
  requestOwnerSave(tab: Tab) {
    if (tab.linkedOwner) send(tab.linkedOwner, { kind: "save", noteId: tab.note.meta.id, sender: myLabel() });
  }

  #findTab(noteId: string): Tab | undefined {
    return tabManager.tabs.find((t) => t.note.meta.id === noteId);
  }

  #onLocalChange(tab: Tab, change: HistoryChange) {
    const targets = tab.linkedOwner ? [tab.linkedOwner] : tab.linkedMirrors;
    if (targets.length === 0) return;
    if (tab.linkedOwner) this.#dirtySinceSaved.add(tab.note.meta.id);
    const msg: ChangeMessage = {
      kind: "change",
      noteId: tab.note.meta.id,
      sender: myLabel(),
      pageId: change.pageId,
      layers: $state.snapshot(change.layers) as LayerDiff[],
      pages: change.pages ? ($state.snapshot(change.pages) as Page[]) : undefined,
    };
    for (const t of targets) send(t, msg);
  }

  #lifecycle(ev: LinkLifecyclePayload) {
    const tab = this.#findTab(ev.note_id);
    if (!tab) return;
    switch (ev.kind) {
      case "mirrorReady": {
        if (!tab.linkedMirrors.includes(ev.mirror)) tab.linkedMirrors = [...tab.linkedMirrors, ev.mirror];
        send(ev.mirror, {
          kind: "init",
          noteId: tab.note.meta.id,
          owner: myLabel(),
          note: snapshotNote(tab.note),
          path: tab.path,
          assets: tab.assets,
          external: tab.external,
        });
        break;
      }
      case "mirrorLeft":
        tab.linkedMirrors = tab.linkedMirrors.filter((m) => m !== ev.mirror);
        break;
      case "promoted":
        tab.linkedOwner = undefined;
        tab.linkedMirrors = ev.mirrors;
        if (this.#dirtySinceSaved.delete(ev.note_id)) tab.markEdited();
        if (tab.path) commands.registerOpenFile(tab.path, tab.note.meta.id);
        popupManager.add({ type: "info", message: `This window now saves "${tab.note.meta.title}".` });
        break;
      case "ownerChanged":
        tab.linkedOwner = ev.owner;
        break;
    }
  }

  async #sync(msg: SyncMessage) {
    switch (msg.kind) {
      case "init": {
        const tab = tabManager.add(msg.note, true, msg.path, msg.assets, msg.external, msg.owner);
        if (tab) tab.linkedOwner = msg.owner;
        break;
      }
      case "change": {
        const tab = this.#findTab(msg.noteId);
        if (!tab) return;
        applyChange(tab, msg);
        if (tab.linkedOwner) {
          this.#dirtySinceSaved.add(msg.noteId);
        } else {
          // Owner: saved from here, and passed on to the other mirrors.
          tab.markEdited();
          for (const mirror of tab.linkedMirrors) if (mirror !== msg.sender) send(mirror, msg);
        }
        break;
      }
      case "save": {
        const tab = this.#findTab(msg.noteId);
        if (!tab || tab.linkedOwner) return;
        if (tab.savePromise) await tab.savePromise;
        const ok = await saveTab(tab, { silent: true });
        // `saveTab` told every mirror about the save; this answers the asker.
        send(msg.sender, { ...savedMessage(tab), ok, requestedBy: msg.sender });
        break;
      }
      case "saved": {
        const tab = this.#findTab(msg.noteId);
        if (!tab || !tab.linkedOwner) return;
        if (msg.ok) {
          this.#dirtySinceSaved.delete(msg.noteId);
          tab.path = msg.path;
          tab.external = msg.external;
        }
        if (msg.requestedBy === myLabel())
          popupManager.add(
            msg.ok
              ? { type: "success", message: "Note saved successfully!" }
              : { type: "destructive", message: "The window that owns this note could not save it." },
          );
        break;
      }
    }
  }
}

function savedMessage(tab: Tab) {
  return { kind: "saved" as const, noteId: tab.note.meta.id, path: tab.path, external: tab.external };
}

/**
 * Applies another window's edit to `tab`, keeping this window's page.
 * Layers are changed in place (`layer.blocks = ...`), so page objects keep
 * their identity and this window's history snapshots stay valid.
 */
function applyChange(tab: Tab, msg: ChangeMessage) {
  const note = tab.note;
  const active = tabManager.tab === tab;

  if (msg.pages) {
    const currentId = note.content.pages[note.state.current_page]?.id;
    note.content.pages = mergePages(note.content.pages, msg.pages);
    const at = note.content.pages.findIndex((p) => p.id === currentId);
    const next = at !== -1 ? at : Math.min(note.state.current_page, note.content.pages.length - 1);
    if (next !== note.state.current_page) note.state.current_page = Math.max(0, next);
  }

  for (const d of msg.layers) {
    const layer = findLayer(note.content.pages, msg.pageId, d.layerId);
    if (!layer) continue;
    const next = applyLayerDiff(layer.blocks, d);
    if (next !== layer.blocks) layer.blocks = next;
  }

  if (active) {
    tab.history.rebaseGesture(msg.layers, !!msg.pages);
    canvasManager.cleanCache();
  }
  note.meta.edited_at = Math.floor(Date.now() / 1000).toString();
}

function findLayer(pages: Page[], pageId: string, layerId: string): Layer | undefined {
  const hinted = pages.find((p) => p.id === pageId)?.layers.find((l) => l.id === layerId);
  if (hinted) return hinted;
  for (const p of pages) {
    const l = p.layers.find((l) => l.id === layerId);
    if (l) return l;
  }
}

/**
 * The incoming page list, reusing this window's page objects wherever the
 * page is unchanged, so history entries that hold them stay valid.
 */
function mergePages(local: Page[], incoming: Page[]): Page[] {
  const byId = new Map(local.map((p) => [p.id, p]));
  return incoming.map((p) => {
    const mine = byId.get(p.id);
    return mine && pageShape(mine) === pageShape(p) ? mine : p;
  });
}

/** A page's settings and layers, with blocks as ids only. */
function pageShape(p: Page) {
  return JSON.stringify({ ...p, layers: p.layers.map((l) => ({ ...l, blocks: l.blocks.map((b) => b.id) })) });
}

export const linkedNotes = new LinkedNotesManager();
