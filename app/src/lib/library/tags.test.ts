import { describe, expect, it } from "vitest";
import { allTags, hasTag, normalizeTags } from "./tags";

describe("tags", () => {
  it("cleans up like the backend", () => {
    expect(normalizeTags(["  Mathe ", "#exam", "", "mathe", "Exam", "Physik"])).toEqual(["Mathe", "exam", "Physik"]);
  });

  it("lists every tag, most used first", () => {
    const files = [{ tags: ["Physik", "exam"] }, { tags: ["Mathe", "Exam"] }, { tags: ["Mathe"] }];
    expect(allTags(files)).toEqual(["exam", "Mathe", "Physik"]);
  });

  it("matches ignoring case", () => {
    expect(hasTag({ tags: ["Exam"] }, "exam")).toBe(true);
    expect(hasTag({ tags: ["Exam"] }, "Mathe")).toBe(false);
  });
});
