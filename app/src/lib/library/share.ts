import type { NoteData } from "#lib/tauri/bindings.ts";

/** What a shared copy leaves out. */
export interface ShareOptions {
  folder: boolean;
  tags: boolean;
  timestamps: boolean;
  bookmarks: boolean;
  regions: boolean;
  /** Only these pages (ids); all when undefined. */
  pages?: string[];
}

/**
 * A clean copy of a note for someone else: a fresh id (it is their note
 * now), the view reset to the first page, and what is private to you
 * (folder, tags, and optionally dates, bookmarks, export regions) left out.
 * Pure, so it is tested.
 */
export function shareCopy(note: NoteData, o: ShareOptions, freshState: NoteData["state"], now: string): NoteData {
  const pages = note.content.pages
    .filter((p) => !o.pages || o.pages.includes(p.id))
    .map((p) => {
      const copy = { ...p };
      if (o.timestamps) delete copy.created_at;
      if (o.bookmarks) delete copy.bookmarked;
      if (o.regions) copy.regions = [];
      return copy;
    });
  return {
    meta: {
      ...note.meta,
      id: crypto.randomUUID(),
      folder: o.folder ? null : note.meta.folder,
      tags: o.tags ? [] : note.meta.tags,
      ...(o.timestamps ? { created_at: now, edited_at: now } : {}),
    },
    content: { ...note.content, pages },
    state: { ...freshState, collapsed_sections: [] },
  };
}
