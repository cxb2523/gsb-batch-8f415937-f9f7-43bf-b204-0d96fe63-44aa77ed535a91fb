import { untrack } from "svelte";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import type { Point } from "#lib/tauri/bindings.ts";
import type { LaserStroke } from "#lib/present/protocol.ts";
import { inputToPath } from "../svg";

/** How long a laser stroke stays fully visible after the pen lifts. */
const HOLD_MS = 600;
/** How long it then takes to fade out. */
const FADE_MS = 700;

/*
 * Laser pointer: temporary ink for pointing at things while presenting.
 * Strokes are never added to the note or to history. The trail is one
 * gesture: strokes stay while you keep pointing (circle something, then
 * underline it) and fade out together once the pen has been up a moment.
 * A new stroke brings back strokes that were already fading. Shown in the
 * editor and sent to the audience window.
 */
class LaserManager {
  strokes = $state<LaserStroke[]>([]);
  /** When the last stroke ended; the whole trail fades from then. */
  #lastEnd?: number;
  #current?: LaserStroke;
  #frame = 0;
  #pathCache = new Map<string, { len: number; width: number; d: string }>();

  constructor() {
    let lastPageId: string | undefined;
    $effect.root(() => {
      $effect(() => {
        const pageId = contentManager.page?.id;
        if (pageId === lastPageId) return;
        lastPageId = pageId;
        untrack(() => this.clear());
      });
    });
  }

  clear() {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#current = undefined;
    this.#lastEnd = undefined;
    if (this.strokes.length) this.strokes = [];
    this.#pathCache.clear();
  }

  begin(p: Point) {
    cancelAnimationFrame(this.#frame);
    const id = crypto.randomUUID();
    this.#lastEnd = undefined;
    const stroke: LaserStroke = { id, points: [p], opacity: 1 };
    for (const s of this.strokes) {
      if (s.opacity !== 1) s.opacity = 1;
    }
    this.strokes.push(stroke);
    // Keep the reactive proxy reference from `this.strokes`, not the raw object.
    this.#current = this.strokes[this.strokes.length - 1];
  }

  add(p: Point) {
    if (!this.#current) return;
    this.#current.points.push(p);
  }

  end() {
    if (!this.#current) return;
    this.#lastEnd = performance.now();
    this.#current = undefined;
    this.#tick();
  }

  /** Cached SVG path for a laser stroke so fading at 60 fps doesn't re-outline it. */
  pathFor(s: LaserStroke, width: number): string {
    const cached = this.#pathCache.get(s.id);
    if (cached && cached.len === s.points.length && cached.width === width) return cached.d;
    const d = inputToPath($state.snapshot(s.points), width, false);
    this.#pathCache.set(s.id, { len: s.points.length, width, d });
    return d;
  }

  /** Fades the trail, one animation frame at a time, until it is gone. */
  #tick = () => {
    cancelAnimationFrame(this.#frame);
    if (this.#current || this.#lastEnd === undefined) return;

    const age = performance.now() - this.#lastEnd - HOLD_MS;
    if (age >= FADE_MS) {
      this.strokes = [];
      this.#pathCache.clear();
      this.#lastEnd = undefined;
      return;
    }
    if (age > 0) {
      const opacity = 1 - age / FADE_MS;
      for (const s of this.strokes) s.opacity = opacity;
    }
    this.#frame = requestAnimationFrame(this.#tick);
  };
}

export const laserManager = new LaserManager();
