import { describe, expect, it } from "vitest";
import type { File } from "#lib/tauri/bindings.ts";
import { folderDropPath, notebookMoves, parentFolder, reorderPaths, sortFiles, sortFolderNames } from "./browser";

const file = (title: string, edited: number, created: number, path = title): File => ({
  title,
  path,
  folder: null,
  created_at: String(created),
  edited_at: String(edited),
  preview: null,
  tags: [],
});

describe("sorting", () => {
  const files = [file("Lecture 10", 5, 1), file("lecture 2", 9, 3), file("Atoms", 5, 2)];

  it("by name, with numbers in order and case ignored", () => {
    expect(sortFiles(files, "name").map((f) => f.title)).toEqual(["Atoms", "lecture 2", "Lecture 10"]);
  });

  it("by date, newest first, ties by name", () => {
    expect(sortFiles(files, "edited").map((f) => f.title)).toEqual(["lecture 2", "Atoms", "Lecture 10"]);
    expect(sortFiles(files, "created").map((f) => f.title)).toEqual(["lecture 2", "Atoms", "Lecture 10"]);
  });

  it("folders A to Z", () => {
    expect(sortFolderNames([{ name: "b" }, { name: "Week 10" }, { name: "Week 9" }, { name: "A" }]).map((f) => f.name)).toEqual([
      "A",
      "b",
      "Week 9",
      "Week 10",
    ]);
  });

  it("custom order puts listed paths first and appends new ones by last edited", () => {
    expect(sortFiles(files, "custom", ["Lecture 10", "Atoms"]).map((f) => f.title)).toEqual([
      "Lecture 10",
      "Atoms",
      "lecture 2",
    ]);
    expect(sortFiles(files, "custom").map((f) => f.title)).toEqual(["lecture 2", "Atoms", "Lecture 10"]);
  });

  it("reorders single or multiple paths cleanly", () => {
    expect(reorderPaths(["a", "b", "c", "d"], ["a"], 3)).toEqual(["b", "c", "a", "d"]);
    expect(reorderPaths(["a", "b", "c", "d"], ["c", "a"], 4)).toEqual(["b", "d", "a", "c"]);
    expect(reorderPaths(["a", "b", "c", "d"], ["c", "d"], 0)).toEqual(["c", "d", "a", "b"]);
    expect(reorderPaths(["a", "b", "c"], ["b"], 1)).toEqual(["a", "b", "c"]);
    expect(reorderPaths(["a", "b", "c"], ["b"], 2)).toEqual(["a", "b", "c"]);
  });
});

describe("drop rules", () => {
  it("knows a folder's parent", () => {
    expect(parentFolder("Uni/Physics")).toBe("Uni");
    expect(parentFolder("Uni")).toBe("");
  });

  it("moves a folder into another, keeping its name", () => {
    expect(folderDropPath("Uni/Physics", "School")).toBe("School/Physics");
    expect(folderDropPath("Uni/Physics", "")).toBe("Physics");
  });

  it("refuses moves into itself, its subfolders, or where it is", () => {
    expect(folderDropPath("Uni", "Uni")).toBeNull();
    expect(folderDropPath("Uni", "Uni/Physics")).toBeNull();
    expect(folderDropPath("Uni/Physics", "Uni")).toBeNull();
    expect(folderDropPath("Uni", "")).toBeNull();
    // A sibling whose name starts the same is fine.
    expect(folderDropPath("Uni", "Uni2")).toBe("Uni2/Uni");
  });

  it("a notebook moves only to another folder", () => {
    expect(notebookMoves(null, "")).toBe(false);
    expect(notebookMoves("Uni", "Uni")).toBe(false);
    expect(notebookMoves("Uni", "")).toBe(true);
  });
});
