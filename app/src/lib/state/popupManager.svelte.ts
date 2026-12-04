import {
  appendNotification,
  defaultPopupKind,
  type Popup,
  type PopupAction,
  type PopupInput,
  type PopupKind,
  type PopupType,
} from "./popupHistory.ts";

export type { Popup, PopupAction, PopupInput, PopupKind, PopupType };

const TEMPORARY_MS = 3500;
const IMPORTANT_MS = 5500;

class PopupManager {
  #queue = $state<Popup[]>([]);
  #history = $state<Popup[]>([]);
  #timeout?: ReturnType<typeof setTimeout>;
  #paused = false;

  centerOpen = $state(false);
  focusedId = $state<string | null>(null);

  add(input: PopupInput) {
    const popup: Popup = {
      ...input,
      id: crypto.randomUUID(),
      kind: input.kind ?? defaultPopupKind(input.type),
      createdAt: Date.now(),
      read: this.centerOpen,
    };

    this.#history = appendNotification(this.#history, popup);
    this.#queue.push(popup);

    if (this.#queue.length === 1) this.#schedule();
  }

  #schedule() {
    clearTimeout(this.#timeout);
    const cur = this.currentPopup;
    if (!cur || this.#paused) return;
    const ms = cur.kind === "permanent" || cur.action ? IMPORTANT_MS : TEMPORARY_MS;
    this.#timeout = setTimeout(() => {
      this.remove();
    }, ms);
  }

  pause() {
    this.#paused = true;
    clearTimeout(this.#timeout);
  }

  resume() {
    if (!this.#paused) return;
    this.#paused = false;
    this.#schedule();
  }

  /** Dismisses the currently visible toast; the entry stays in `history`. */
  remove(index: number = 0) {
    clearTimeout(this.#timeout);
    // The toast that paused may leave without a mouseleave (a tap on its ×).
    this.#paused = false;
    this.#queue.splice(index, 1);
    if (this.currentPopup) this.#schedule();
  }

  openCenter(focusId?: string) {
    this.centerOpen = true;
    this.focusedId = focusId ?? null;
    this.markAllRead();
    if (focusId && this.currentPopup?.id === focusId) this.remove();
  }

  closeCenter() {
    this.centerOpen = false;
    this.focusedId = null;
  }

  toggleCenter() {
    if (this.centerOpen) this.closeCenter();
    else this.openCenter();
  }

  markAllRead() {
    if (this.#history.every((n) => n.read)) return;
    this.#history = this.#history.map((n) => (n.read ? n : { ...n, read: true }));
  }

  dismiss(id: string) {
    this.#history = this.#history.filter((n) => n.id !== id);
    if (this.focusedId === id) this.focusedId = null;
  }

  clearTemporary() {
    this.#history = this.#history.filter((n) => n.kind !== "temporary");
  }

  clearAll() {
    this.#history = [];
    this.focusedId = null;
  }

  get currentPopup() {
    return this.#queue[0];
  }

  get history() {
    return this.#history;
  }

  get unreadPermanentCount() {
    return this.#history.reduce((n, p) => n + (!p.read && p.kind === "permanent" ? 1 : 0), 0);
  }

  get hasUnreadDestructive() {
    return this.#history.some((p) => !p.read && p.type === "destructive");
  }

  get hasUnreadWarning() {
    return this.#history.some((p) => !p.read && p.type === "warning");
  }
}

export const popupManager = new PopupManager();
