import type { Importer, ImportedMedia } from "#lib/plugins/importTypes.ts";
import { importAccept, importerFor } from "#lib/plugins/importers.svelte.ts";
import { defaultsStore } from "#lib/state/defaultsStore.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { commands } from "#lib/tauri/bindings.ts";
import { openNotes } from "#lib/util/notes.svelte.ts";
import { firstContentLayerIndex } from "../layers";
import { pickFiles, readAsDataUrl } from "./image";
import { toPage } from "./importedNote";
import { openPdf, renderPdfPage, type PdfSource } from "./pdf.svelte";

/*
 * Opens a file through a plugin's importer as a new notebook. It opens
 * like a notebook from an exported file: unsaved, in no file, with the
 * "Save to library…" banner. The attachments go into the new tab's asset
 * session as they are stored, so nothing large stays in memory.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** "Import…": picks files any importer opens and imports them. */
export async function pickAndImport() {
  await importFiles(await pickFiles(importAccept(), true));
}

/** Opens each file with the importer for its extension; reports the ones none can open. */
export async function importFiles(files: File[]) {
  for (const file of files) {
    const importer = importerFor(file.name);
    if (importer) await importNotebook(file, importer);
    else popupManager.add({ type: "warning", message: `RedNotes Plus cannot open "${file.name}".` });
  }
}

export async function importNotebook(file: File, importer: Importer): Promise<boolean> {
  const session = crypto.randomUUID();
  const media = new MediaStore(session);
  try {
    const imported = await importer.import(file);
    if (!imported.pages?.length) {
      popupManager.add({ type: "warning", message: `"${file.name}" contains no pages.` });
      return false;
    }

    const template = $state.snapshot(defaultsStore.store.page);
    const pages = [];
    for (const p of imported.pages) {
      // Stored first: `toPage` is synchronous and only needs their ids.
      for (const b of p.blocks) if (b.type === "Image") await media.store(b.media, b.width);
      const background = p.background && {
        asset: await media.store(p.background, p.width),
        text: await media.text(p.background),
      };
      pages.push(toPage(p, template, (m) => media.id(m), background));
    }

    const data = await commands.newNote();
    data.meta.title = imported.title?.trim() || file.name.replace(/\.[^.]*$/, "");
    data.content.pages = pages;
    data.state.current_page = 0;
    data.state.current_layer = Math.max(0, firstContentLayerIndex(pages[0].layers));
    openNotes([{ note_data: data, path: "", assets: session, is_external: true }]);
    if (imported.warnings?.length)
      popupManager.add({
        type: "warning",
        title: `Imported "${data.meta.title}" with gaps`,
        message: imported.warnings.join("; "),
      });
    return true;
  } catch (e) {
    commands.closeAssetSession(session);
    popupManager.add({
      type: "destructive",
      message: `"${file.name}" could not be imported (${importer.label}): ${errorText(e)}`,
    });
    return false;
  } finally {
    await media.close();
  }
}

/**
 * Stores each image and PDF page once, however many pages or blocks use
 * it (a GoodNotes notebook shares one paper PDF between its pages).
 */
class MediaStore {
  #ids = new Map<Blob, Map<number, string>>();
  #pdfs = new Map<Blob, PdfSource>();

  session: string;

  constructor(session: string) {
    this.session = session;
  }

  #page(m: ImportedMedia) {
    return m.kind === "pdf" ? m.page : 0;
  }

  /** The asset id of media already stored. */
  id(m: ImportedMedia): string {
    const id = this.#ids.get(m.data)?.get(this.#page(m));
    if (!id) throw new Error("an attachment was used before it was stored");
    return id;
  }

  /** Stores `m` (a PDF page rendered sharp at `widthUnits`) and returns its asset id. */
  async store(m: ImportedMedia, widthUnits: number): Promise<string> {
    const byPage = this.#ids.get(m.data) ?? new Map<number, string>();
    this.#ids.set(m.data, byPage);
    const known = byPage.get(this.#page(m));
    if (known) return known;

    const dataUrl =
      m.kind === "pdf"
        ? await renderPdfPage(await this.#pdf(m.data), m.page, widthUnits)
        : await readAsDataUrl(m.data.type ? m.data : new Blob([m.data], { type: await sniff(m.data) }));
    const id = crypto.randomUUID();
    if (!(await commands.addAsset(this.session, id, dataUrl)))
      throw new Error("an attachment could not be stored");
    byPage.set(this.#page(m), id);
    return id;
  }

  /** A PDF page's text, so search finds it. */
  async text(m: ImportedMedia): Promise<string> {
    if (m.kind !== "pdf") return "";
    return (await this.#pdf(m.data)).pageText(m.page).catch(() => "");
  }

  async #pdf(data: Blob): Promise<PdfSource> {
    let src = this.#pdfs.get(data);
    if (!src) {
      src = await openPdf(new File([data], "import.pdf", { type: "application/pdf" }));
      this.#pdfs.set(data, src);
    }
    return src;
  }

  async close() {
    for (const src of this.#pdfs.values()) await src.close().catch(() => {});
    this.#pdfs.clear();
  }
}

/** An image's mime type from its first bytes, for a Blob given without one. */
async function sniff(data: Blob): Promise<string> {
  const b = new Uint8Array(await data.slice(0, 12).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49) return "image/gif";
  if (b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return "application/octet-stream";
}
