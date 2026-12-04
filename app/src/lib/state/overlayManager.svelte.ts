class OverlayManager {
  #stack = $state<string[]>([]);

  get open() {
    return this.#stack.at(-1);
  }

  has(modal: string) {
    return this.#stack.includes(modal);
  }

  /** Replaces any open overlays with `modal`. */
  setOpen(modal: string) {
    this.#stack = [modal];
  }

  /** Opens `modal` above the current overlay(s); `close()` returns to them. */
  push(modal: string) {
    this.#stack = [...this.#stack.filter((m) => m !== modal), modal];
  }

  /** Closes the top-most overlay. */
  close() {
    if (this.#stack.length > 0) this.#stack = this.#stack.slice(0, -1);
  }

  /** Closes every open overlay. */
  closeAll() {
    this.#stack = [];
  }
}

export const overlayManager = new OverlayManager();
