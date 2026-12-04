import { describe, expect, test } from "vitest";
import { matchesShortcut, parseShortcut, type KeyLike } from "./shortcuts.ts";

function ev(key: string, mods: Partial<Omit<KeyLike, "key">> = {}): KeyLike {
  return {
    key,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...mods,
  };
}

describe("command shortcuts", () => {
  test("parses modifiers and keys case-insensitively", () => {
    const s = parseShortcut("Ctrl+Shift+T");
    expect(matchesShortcut(ev("T", { ctrlKey: true, shiftKey: true }), s)).toBe(true);
    expect(matchesShortcut(ev("t", { ctrlKey: true, shiftKey: true }), s)).toBe(true);
    expect(matchesShortcut(ev("t", { ctrlKey: true }), s)).toBe(false);
  });

  test("handles punctuation, function keys, and bare keys", () => {
    expect(matchesShortcut(ev(",", { ctrlKey: true }), parseShortcut("Ctrl+,"))).toBe(true);
    expect(matchesShortcut(ev("F5"), parseShortcut("F5"))).toBe(true);
    expect(matchesShortcut(ev("p"), parseShortcut("p"))).toBe(true);
    expect(matchesShortcut(ev("P", { shiftKey: true }), parseShortcut("p"))).toBe(false);
    expect(matchesShortcut(ev("PageDown"), parseShortcut("PageDown"))).toBe(true);
  });
});
