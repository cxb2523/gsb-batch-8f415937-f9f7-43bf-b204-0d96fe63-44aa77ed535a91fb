import type { Block } from "#lib/tauri/bindings.ts";

/*
 * Block-level changes to one layer, as ids rather than whole arrays.
 *
 * History stores a layer's before/after `blocks` arrays. Writing one of
 * those back is only right while nothing else has changed the layer since:
 * with a linked window editing the same note, it would also undo whatever
 * that window drew in between. A diff touches only the blocks the step
 * itself added, removed or reordered. This works because blocks are never
 * edited in place: a changed block gets a new id, so every edit is "remove
 * some ids, add some blocks", plus a new z-order (`arrange.ts`).
 */

export interface LayerDiff {
  layerId: string;
  /** Ids the step removed. */
  removed: string[];
  /** Blocks the step added. */
  added: Block[];
  /** Ids of the layer after the step: where added blocks go, and the z-order. */
  order: string[];
  /** The step changed the z-order of blocks it kept. */
  reordered: boolean;
}

export function diffBlocks(layerId: string, from: readonly Block[], to: readonly Block[]): LayerDiff {
  const fromIds = new Set(from.map((b) => b.id));
  const toIds = new Set(to.map((b) => b.id));
  const kept = (ids: Set<string>) => (b: Block) => ids.has(b.id);
  const keptFrom = from.filter(kept(toIds));
  const keptTo = to.filter(kept(fromIds));
  return {
    layerId,
    removed: from.filter((b) => !toIds.has(b.id)).map((b) => b.id),
    added: to.filter((b) => !fromIds.has(b.id)),
    order: to.map((b) => b.id),
    reordered: keptFrom.some((b, i) => b.id !== keptTo[i].id),
  };
}

export function isEmptyDiff(d: LayerDiff) {
  return d.removed.length === 0 && d.added.length === 0 && !d.reordered;
}

/**
 * Applies `diff` to `current`. Added blocks go right after the block that
 * preceded them in `diff.order`, or after its last surviving predecessor;
 * blocks named in `diff.order` then take that relative order, while blocks
 * it does not know (added elsewhere since) keep their places. Ids already
 * present are not added twice, so applying a diff again is a no-op.
 * Returns `current` itself when nothing changes.
 */
export function applyLayerDiff(current: readonly Block[], diff: LayerDiff): Block[] {
  if (isEmptyDiff(diff)) return current as Block[];
  const removed = new Set(diff.removed);
  const present = new Set(current.map((b) => b.id));
  const added = new Map(diff.added.filter((b) => !present.has(b.id)).map((b) => [b.id, b]));

  // Blocks to insert after each anchor id (null: before everything).
  const after = new Map<string | null, Block[]>();
  let anchor: string | null = null;
  for (const id of diff.order) {
    const b = added.get(id);
    if (!b) {
      anchor = id;
      continue;
    }
    const list = after.get(anchor);
    if (list) list.push(b);
    else after.set(anchor, [b]);
  }

  const out: Block[] = [...(after.get(null) ?? [])];
  after.delete(null);
  for (const b of current) {
    if (!removed.has(b.id)) out.push(b);
    // An anchor that was removed still places what follows it here.
    const next = after.get(b.id);
    if (next) {
      out.push(...next);
      after.delete(b.id);
    }
  }
  for (const rest of after.values()) out.push(...rest);

  if (diff.reordered) {
    // The slots of known blocks, refilled in the diff's order.
    const rank = new Map(diff.order.map((id, i) => [id, i]));
    const slots: number[] = [];
    out.forEach((b, i) => rank.has(b.id) && slots.push(i));
    const known = slots.map((i) => out[i]).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    slots.forEach((slot, i) => (out[slot] = known[i]));
  }

  return sameItems(out, current) ? (current as Block[]) : out;
}

/**
 * Moves a layer from `from` to `to` (an undo or redo step). When the layer
 * still holds exactly `from`, this is `to` itself; otherwise only the step's
 * own changes are made.
 */
export function rebaseBlocks(
  current: readonly Block[],
  layerId: string,
  from: readonly Block[],
  to: readonly Block[],
): Block[] {
  if (sameItems(current, from)) return [...to];
  return applyLayerDiff(current, diffBlocks(layerId, from, to));
}

/** By identity: blocks are never edited in place. */
export function sameItems<T>(a: readonly T[], b: readonly T[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
