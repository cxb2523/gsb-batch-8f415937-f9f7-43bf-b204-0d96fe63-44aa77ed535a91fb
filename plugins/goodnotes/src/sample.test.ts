import { expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { importGoodNotes } from "./main.ts";

/*
 * Real notebooks hold personal ink and names, so none is checked in. Point
 * GOODNOTES_SAMPLE at a .goodnotes file to read a real one end to end.
 */
const sample = process.env.GOODNOTES_SAMPLE;

it.skipIf(!sample || !existsSync(sample))("imports a real notebook", async () => {
  const nb = await importGoodNotes(new Uint8Array(readFileSync(sample!)));
  expect(nb.pages.length).toBeGreaterThan(0);
  for (const p of nb.pages) {
    expect(p.width).toBeGreaterThan(0);
    for (const b of p.blocks) {
      if (b.type === "Stroke") for (const pt of b.points) expect(Number.isFinite(pt.x + pt.y + pt.pressure)).toBe(true);
    }
  }
});
