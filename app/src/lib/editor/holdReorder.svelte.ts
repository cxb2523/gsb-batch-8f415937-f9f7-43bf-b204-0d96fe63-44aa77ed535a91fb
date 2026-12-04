/*
 * Reordering a row of buttons (toolbar swatches, pen presets) in place.
 *
 * - Mouse: drag an item a few pixels to move it; right-click calls `onHold`.
 * - Pen and finger: hold still to pick an item up, then drag it. Held and
 *   released without moving calls `onHold`. Dragging without holding first
 *   scrolls the row, done here by hand: the row is `touch-action: none`,
 *   or the browser would take a drag after the hold over as a pan and
 *   cancel the pointer.
 *
 * A pen held still on Windows also fires `contextmenu` (press and hold is
 * the pen's right-click). That event is a pen press here, not a right-click:
 * it picks the item up like the hold timer does, and never calls `onHold`
 * itself, which happens on release.
 *
 * A tap stays an ordinary click; every other gesture swallows its click.
 */

const HOLD_MS = 350;
/** Pixels a press may wander before it is a drag (or a scroll). */
const TOLERANCE = 8;

export interface HoldReorderOptions {
  /** Moves the item at `from` to `to`. */
  onMove: (from: number, to: number) => void;
  /** A right-click, or a pen/finger hold released without moving. */
  onHold: (index: number, x: number, y: number) => void;
  /** The scrolling row, scrolled by hand for pen and finger drags. */
  scroller?: () => HTMLElement | undefined;
}

interface Press {
  index: number;
  pointerId: number;
  mouse: boolean;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  mode: "pending" | "scroll" | "drag";
  /** Moved since the item was picked up. */
  moved: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

let nextGroup = 0;

export class HoldReorder {
  /** Index of the item being dragged, and the index it would go to. */
  from = $state<number>();
  over = $state<number>();

  #o: HoldReorderOptions;
  #group = String(nextGroup++);
  #press: Press | undefined;
  #suppressClick = false;
  /** When a pen or finger last went down, for `contextmenu` events that do not say. */
  #touchAt = 0;

  constructor(options: HoldReorderOptions) {
    this.#o = options;
  }

  get dragging() {
    return this.from !== undefined;
  }

  /** `use:reorder.item={index}` on each button of the row. */
  item = (node: HTMLElement, index: number) => {
    let i = index;
    node.dataset.reorderGroup = this.#group;
    node.dataset.reorderIndex = String(i);

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.#end();
      this.#suppressClick = false;
      const mouse = e.pointerType === "mouse";
      if (!mouse) this.#touchAt = performance.now();
      const press: Press = {
        index: i,
        pointerId: e.pointerId,
        mouse,
        x: e.clientX,
        y: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        mode: "pending",
        moved: false,
      };
      if (!mouse) press.timer = setTimeout(() => this.#pickUp(), HOLD_MS);
      this.#press = press;
      try {
        node.setPointerCapture(e.pointerId);
      } catch {
        // Already lifted.
      }
    };

    const move = (e: PointerEvent) => {
      const p = this.#press;
      if (!p || e.pointerId !== p.pointerId) return;
      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > TOLERANCE;

      if (p.mode === "pending" && far) {
        clearTimeout(p.timer);
        if (p.mouse) this.#pickUp();
        else p.mode = "scroll";
      }
      if (p.mode === "scroll") {
        const s = this.#o.scroller?.();
        if (s) s.scrollBy(-dx, -dy);
        this.#suppressClick = true;
      } else if (p.mode === "drag") {
        if (far) p.moved = true;
        const over = this.#hit(e.clientX, e.clientY);
        if (over !== undefined) this.over = over;
      }
    };

    const up = (e: PointerEvent) => {
      const p = this.#press;
      if (!p || e.pointerId !== p.pointerId) return;
      if (p.mode === "drag") {
        const { from, over } = this;
        if (from !== undefined && over !== undefined && from !== over) this.#o.onMove(from, over);
        else if (!p.moved && !p.mouse) this.#o.onHold(p.index, p.x, p.y);
      }
      this.#end();
    };

    const cancel = (e: PointerEvent) => {
      if (this.#press?.pointerId === e.pointerId) this.#end();
    };

    const contextmenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const type = (e as PointerEvent).pointerType;
      const touch = type ? type !== "mouse" : performance.now() - this.#touchAt < 1500;
      if (!touch) return this.#o.onHold(i, e.clientX, e.clientY);
      // The pen's press and hold: pick up, if this press is still undecided.
      if (this.#press?.mode === "pending") this.#pickUp();
    };

    const click = (e: MouseEvent) => {
      if (!this.#suppressClick) return;
      this.#suppressClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    node.addEventListener("pointerdown", down);
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", cancel);
    node.addEventListener("lostpointercapture", cancel);
    node.addEventListener("contextmenu", contextmenu);
    node.addEventListener("click", click, true);

    return {
      update(next: number) {
        i = next;
        node.dataset.reorderIndex = String(i);
      },
      destroy: () => {
        if (this.#press && this.#press.index === i) this.#end();
        node.removeEventListener("pointerdown", down);
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", up);
        node.removeEventListener("pointercancel", cancel);
        node.removeEventListener("lostpointercapture", cancel);
        node.removeEventListener("contextmenu", contextmenu);
        node.removeEventListener("click", click, true);
      },
    };
  };

  #pickUp() {
    const p = this.#press;
    if (!p || p.mode === "drag") return;
    clearTimeout(p.timer);
    p.mode = "drag";
    this.#suppressClick = true;
    this.from = p.index;
    this.over = p.index;
  }

  #hit(x: number, y: number): number | undefined {
    const el = document
      .elementsFromPoint(x, y)
      .find((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.reorderGroup === this.#group);
    const i = el ? Number(el.dataset.reorderIndex) : NaN;
    return Number.isInteger(i) ? i : undefined;
  }

  #end() {
    clearTimeout(this.#press?.timer);
    this.#press = undefined;
    this.from = undefined;
    this.over = undefined;
  }
}
