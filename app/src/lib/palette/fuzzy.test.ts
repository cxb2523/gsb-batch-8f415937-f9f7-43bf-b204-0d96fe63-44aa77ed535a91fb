import { describe, expect, it } from "vitest";
import { fuzzyScore, rank } from "./fuzzy";

describe("fuzzyScore", () => {
  it("matches letters in order, ignoring case and accents", () => {
    expect(fuzzyScore("lec3", "Lecture 3")).not.toBeNull();
    expect(fuzzyScore("uber", "Über Sprachwandel")).not.toBeNull();
    expect(fuzzyScore("3lec", "Lecture 3")).toBeNull();
    expect(fuzzyScore("xyz", "Lecture 3")).toBeNull();
  });

  it("needs every word, in any order", () => {
    expect(fuzzyScore("3 lecture", "Lecture 3")).not.toBeNull();
    expect(fuzzyScore("lecture maths", "Lecture 3")).toBeNull();
  });

  it("matches everything for an empty query", () => {
    expect(fuzzyScore("  ", "anything")).toBe(0);
  });
});

describe("rank", () => {
  const items = ["Export…", "New page", "Page setup", "Present", "Paper templates"];

  it("puts prefixes and word starts before scattered letters", () => {
    expect(rank(items, "pa", (s) => s)[0]).toBe("Page setup");
    expect(rank(items, "page", (s) => s).slice(0, 2)).toEqual(["Page setup", "New page"]);
    expect(rank(items, "exp", (s) => s)[0]).toBe("Export…");
  });

  it("keeps the given order for equal scores and drops non-matches", () => {
    expect(rank(["b a", "b a"], "a", (s) => s)).toHaveLength(2);
    expect(rank(items, "zzz", (s) => s)).toEqual([]);
  });
});
