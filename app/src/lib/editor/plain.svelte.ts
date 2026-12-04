import type { Block, NoteData } from "#lib/tauri/bindings.ts";

/*
 * The note is deep `$state`, so every block and every point in it is read
 * through a Svelte proxy. That is fine for the UI, but code that walks every
 * point of a page (hit testing, painting, the eraser) ran up to 40 times
 * slower through the proxies: a lasso on a page of 7000 strokes took 0.8 s.
 *
 * Blocks are never changed under the same id (see blocks.ts), so a plain
 * copy taken once stays right for as long as the id exists. Hot paths read
 * these copies instead of the note. They are for reading only: a change
 * still assigns new blocks to the note as before.
 */

const byId = new Map<string, Block>();
/** Plain lists by the identity of the (proxied) `blocks` array they copy. */
const lists = new WeakMap<readonly Block[], Block[]>();

/** A plain, unproxied copy of `b`. */
export function plainBlock(b: Block): Block {
  let p = byId.get(b.id);
  if (!p) {
    p = $state.snapshot(b) as Block;
    byId.set(b.id, p);
  }
  return p;
}

/**
 * Plain copies of a layer's blocks, in order. Layers get a new `blocks`
 * array on every change, so the list is cached by that array.
 */
export function plainBlocks(blocks: readonly Block[]): Block[] {
  let p = lists.get(blocks);
  if (!p) {
    p = blocks.map(plainBlock);
    lists.set(blocks, p);
  }
  return p;
}

/**
 * `$state.snapshot(note)` without walking every block through the proxies
 * again: the blocks come from the plain copies above. On a page of 7000
 * strokes this took a save from 400 ms of frozen UI to a few.
 */
export function snapshotNote(note: NoteData): NoteData {
  const { content, ...rest } = note;
  return {
    ...$state.snapshot(rest),
    content: {
      ...$state.snapshot({ ...content, pages: [] }),
      pages: content.pages.map((page) => {
        const { layers, ...fields } = page;
        return {
          ...$state.snapshot(fields),
          layers: layers.map((layer) => {
            const { blocks, ...layerFields } = layer;
            return { ...$state.snapshot(layerFields), blocks: plainBlocks(blocks) };
          }),
        };
      }),
    },
  } as NoteData;
}

/** Forgets the copies of blocks whose id is not in `live`. */
export function prunePlain(live: Set<string>) {
  for (const id of byId.keys()) if (!live.has(id)) byId.delete(id);
}
