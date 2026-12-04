import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import type { Point } from "#lib/tauri/bindings.ts";
import type { ToolHandler, ToolHandlers } from "./types";

let last: Point | undefined;

const down: ToolHandler = (p) => {
  last = p;
  canvasManager.eraser(p);
};
const move: ToolHandler = (p) => {
  canvasManager.eraseAlong(last ?? p, p);
  last = p;
};
const up: ToolHandler = () => {
  last = undefined;
  canvasManager.finishErasing();
};
const cancel = () => {
  last = undefined;
  canvasManager.cancelErasing();
};

export const eraser: ToolHandlers = { down, move, up, cancel };
