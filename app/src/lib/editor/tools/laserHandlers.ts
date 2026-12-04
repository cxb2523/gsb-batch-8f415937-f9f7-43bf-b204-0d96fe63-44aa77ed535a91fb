import { laserManager } from "#lib/editor/state/laserManager.svelte.ts";
import type { ToolHandler, ToolHandlers } from "./types";

const down: ToolHandler = (p, e) => {
  if (e.button === 0) laserManager.begin(p);
};
const move: ToolHandler = (p) => laserManager.add(p);
const up: ToolHandler = () => laserManager.end();

// The laser is never saved: a cancelled trail simply fades like any other.
export const laser: ToolHandlers = { down, move, up, cancel: () => laserManager.end() };
