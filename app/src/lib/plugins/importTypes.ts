import type { Shape } from "#lib/editor/shapes.ts";
import type { Point } from "#lib/tauri/bindings.ts";

/*
 * What a plugin's importer hands back: a whole notebook in content units
 * (192 per inch, `pageFormats.ts`), without ids, layers or attachments.
 * The app adds those (`editor/import/importNote.svelte.ts`), so a change
 * to the note format does not break importers. Types only: plugins import
 * this file at build time.
 */

/**
 * The bytes a page background or an image shows: an image file (PNG,
 * JPEG, ...) or one page of a PDF (1-based). Pass the same Blob for the
 * same file and it is stored, and rendered, once.
 */
export type ImportedMedia = { kind: "image"; data: Blob } | { kind: "pdf"; data: Blob; page: number };

interface Ink {
  /** `#rrggbb` */
  color: string;
  thickness: number;
  /** Below 1 draws as a highlighter (multiplied with what is under it). Default 1. */
  opacity?: number;
  /** A closed outline's fill (`#rrggbb`) and its opacity (default 1). */
  fill?: string;
  fill_opacity?: number;
}

export type ImportedBlock =
  /**
   * Ink along `points`. `smoothed` points are drawn as given (a sampled
   * curve); otherwise they are cleaned up like pen input. `thinning` is how
   * much `pressure` changes the width (0..1, see `editor/pressure.ts`); at a
   * pressure of 0.5 the width is `thickness`.
   */
  | ({ type: "Stroke"; points: Point[]; smoothed?: boolean; thinning?: number } & Ink)
  /** A line, polygon, ellipse or polyline, drawn as the shape tool draws it. */
  | ({ type: "Shape"; shape: Shape } & Ink)
  /** `rotation` in radians clockwise around the box centre. */
  | { type: "Text"; x: number; y: number; width: number; text: string; font_size: number; color: string; rotation?: number }
  | { type: "Image"; x: number; y: number; width: number; height: number; media: ImportedMedia; rotation?: number };

export interface ImportedPage {
  width: number;
  height: number;
  name?: string;
  /** Unix ms */
  created_at?: number;
  /** Drawn stretched over the whole page, below the ink (a PDF page or a picture of the paper). */
  background?: ImportedMedia;
  /** `#rrggbb`; default white. */
  background_color?: string;
  /** In drawing order, bottom first. */
  blocks: ImportedBlock[];
}

export interface ImportedNote {
  title: string;
  pages: ImportedPage[];
  /** What could not be imported, in a few words each ("2 elements left out (unknown kind 9)"). */
  warnings?: string[];
}

export interface Importer {
  id: string;
  /** What it opens, for the file picker and messages ("GoodNotes notebook"). */
  label: string;
  /** File extensions it opens, without the dot ("goodnotes"). */
  extensions: string[];
  import(file: File): Promise<ImportedNote>;
}
