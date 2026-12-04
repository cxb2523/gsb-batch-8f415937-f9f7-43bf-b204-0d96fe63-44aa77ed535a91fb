import { describe, expect, it } from "vitest";
import type { Block } from "#lib/tauri/bindings.ts";
import { applyLayerDiff, diffBlocks, isEmptyDiff, rebaseBlocks } from "./layerDiff";

const b = (id: string) => ({ type: "Text", id, x: 0, y: 0, width: 10, text: id, font_size: 12, color: "#000" }) as Block;
const ids = (blocks: Block[]) => blocks.map((x) => x.id).join("");

describe("layer diffs", () => {
  it("reproduces the step on an unchanged layer", () => {
    const from = [b("a"), b("b"), b("c")];
    const to = [b("a"), b("d"), b("c")];
    expect(ids(applyLayerDiff(from, diffBlocks("l", from, to)))).toBe("adc");
  });

  it("keeps blocks added elsewhere in the meantime", () => {
    // This window drew "c"; another drew "x" before the change arrived.
    const from = [b("a"), b("b")];
    const to = [b("a"), b("b"), b("c")];
    const current = [b("a"), b("b"), b("x")];
    expect(ids(applyLayerDiff(current, diffBlocks("l", from, to)))).toBe("abcx");
  });

  it("undoes only the step's own block", () => {
    const before = [b("a")];
    const after = [b("a"), b("s")];
    const current = [b("a"), b("s"), b("x")];
    expect(ids(rebaseBlocks(current, "l", after, before))).toBe("ax");
  });

  it("returns the stored array when nothing else changed", () => {
    const before = [b("a")];
    const after = [...before, b("s")];
    expect(rebaseBlocks(after, "l", after, before)).toEqual(before);
  });

  it("places blocks whose anchor is gone after its last surviving predecessor", () => {
    const from = [b("a"), b("b")];
    const to = [b("a"), b("b"), b("c")];
    const current = [b("a"), b("x")]; // "b" was erased elsewhere
    expect(ids(applyLayerDiff(current, diffBlocks("l", from, to)))).toBe("axc");
  });

  it("is idempotent", () => {
    const from = [b("a")];
    const to = [b("a"), b("c")];
    const d = diffBlocks("l", from, to);
    const once = applyLayerDiff(from, d);
    expect(applyLayerDiff(once, d)).toBe(once);
  });

  it("carries a change of z-order", () => {
    const from = [b("a"), b("b"), b("c")];
    const to = [b("b"), b("c"), b("a")];
    const d = diffBlocks("l", from, to);
    expect(isEmptyDiff(d)).toBe(false);
    expect(ids(applyLayerDiff([...from, b("x")], d))).toBe("bcax");
  });

  it("is empty for no change", () => {
    const from = [b("a"), b("b")];
    expect(isEmptyDiff(diffBlocks("l", from, [...from]))).toBe(true);
  });
});
