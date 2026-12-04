import { describe, expect, it } from "vitest";
import type { NoteData, Page } from "#lib/tauri/bindings.ts";
import { shareCopy } from "./share";

const page = (id: string, extra: Partial<Page> = {}) =>
  ({ id, name: id, layers: [], regions: [{ id: "r" }], created_at: 5, bookmarked: true, ...extra }) as unknown as Page;

const note = {
  meta: { id: "mine", title: "Physics", folder: "Uni", tags: ["exam"], created_at: "1", edited_at: "2" },
  content: { pages: [page("a"), page("b"), page("c")] },
  state: { zoom: 3, pan_x: 10, pan_y: 20, current_page: 2, current_layer: 0, collapsed_sections: ["s"] },
} as unknown as NoteData;
const fresh = { zoom: 1, pan_x: 0, pan_y: 0, current_page: 0, current_layer: 0, collapsed_sections: [] } as unknown as NoteData["state"];

const none = { folder: false, tags: false, timestamps: false, bookmarks: false, regions: false };

describe("shareCopy", () => {
  it("gets a fresh id and a reset view, nothing else changes by default", () => {
    const c = shareCopy(note, none, fresh, "9");
    expect(c.meta.id).not.toBe("mine");
    expect(c.state.current_page).toBe(0);
    expect(c.state.zoom).toBe(1);
    expect(c.meta.folder).toBe("Uni");
    expect(c.content.pages).toHaveLength(3);
    expect(c.content.pages[0].bookmarked).toBe(true);
  });

  it("leaves out what is asked", () => {
    const c = shareCopy(note, { folder: true, tags: true, timestamps: true, bookmarks: true, regions: true }, fresh, "9");
    expect(c.meta.folder).toBeNull();
    expect(c.meta.tags).toEqual([]);
    expect(c.meta.created_at).toBe("9");
    expect(c.meta.edited_at).toBe("9");
    expect("created_at" in c.content.pages[0]).toBe(false);
    expect("bookmarked" in c.content.pages[0]).toBe(false);
    expect(c.content.pages[0].regions).toEqual([]);
  });

  it("keeps only the picked pages, and does not change the original", () => {
    const c = shareCopy(note, { ...none, bookmarks: true, pages: ["c", "a"] }, fresh, "9");
    expect(c.content.pages.map((p) => p.id)).toEqual(["a", "c"]);
    expect(note.content.pages[0].bookmarked).toBe(true);
  });
});
