import type { Point } from "#lib/tauri/bindings.ts";

export type ToolHandler = (p: Point, e: PointerEvent) => void;

export interface ToolHandlers {
  down?: ToolHandler;
  move?: ToolHandler;
  up?: ToolHandler;
  /**
   * Drops the gesture without changing the note, instead of `up`. A finger
   * drawing (`touch_draw`) is cancelled when a second finger follows at
   * once (the two were a pan, a pinch or a tap), and when a pen takes over
   * from a finger. Every tool has one; changes the tool makes only on `up`
   * need nothing undone here.
   */
  cancel?: () => void;
}
