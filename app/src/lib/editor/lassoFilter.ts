import type { Block } from "#lib/tauri/bindings.ts";

/*
 * Which kinds of block the lasso picks up, e.g. only strokes to lasso ink
 * written over a photo without the photo. At least one kind stays on: a
 * lasso that can select nothing would only look broken.
 */

export type BlockType = Block["type"];

// A record rather than a list, so a new block type fails to compile here.
const ALL: Record<BlockType, true> = { Stroke: true, Text: true, Image: true };
export const BLOCK_TYPES = Object.keys(ALL) as BlockType[];

/** `types` with `type` switched on or off; switching off the last one does nothing. */
export function toggleType(types: readonly BlockType[], type: BlockType): BlockType[] {
  if (!types.includes(type)) return BLOCK_TYPES.filter((t) => t === type || types.includes(t));
  return types.length > 1 ? types.filter((t) => t !== type) : [...types];
}

/** A saved filter, or undefined if it is not a non-empty list of block types. */
export function parseTypes(raw: unknown): BlockType[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const types = BLOCK_TYPES.filter((t) => raw.includes(t));
  return types.length > 0 ? types : undefined;
}
