import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import type { ToolHandler, ToolHandlers } from "./types";

/** The shape tool: press, drag the figure open, lift to place it (see figures.ts). */
const down: ToolHandler = (p, e) => {
  if (e.button !== 0 && !canvasManager.heldTool) return;
  canvasManager.startFigure(p);
};
const move: ToolHandler = (p) => {
  if (canvasManager.drawing) canvasManager.dragFigure(p);
};
const up: ToolHandler = () => {
  canvasManager.drawing = false;
  canvasManager.finishStroke();
};
const cancel = () => {
  canvasManager.drawing = false;
  canvasManager.cancelStroke();
};

export const shape: ToolHandlers = { down, move, up, cancel };
