import { page } from "$app/state";
import { sessionAssets } from "#lib/editor/assets.ts";
import { bytesToBase64, extractEmbeddedRnpf } from "#lib/editor/export/embed.ts";
import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { commands, type DroppedFiles } from "#lib/tauri/bindings.ts";
import { openNotes } from "#lib/util/notes.svelte.ts";
import type { Point2D } from "#lib/util/canvasBounds.ts";
import { insertImageFile } from "./image";
import { importFiles } from "./importNote.svelte";
import { pdfImport } from "./pdfImport.svelte";

/*
 * Images and PDFs dropped on the window (see `handle_drag_drop.rs`). The
 * backend has copied them into a temporary asset session; they are read
 * from there by URL, handed to the same paths as the toolbar's insert
 * button, and the session is closed again. Images land where they were
 * dropped; a PDF opens the import dialog. Files containing embedded `.rnpf`
 * notebook data can be opened directly as editable notebooks. Any other
 * file goes to a plugin's importer, which opens it as a new notebook.
 */

/** Gap between several images dropped at once (content units). */
const STACK = 24;

export async function handleDroppedFiles({ session, files, x, y }: DroppedFiles) {
  try {
    const inEditor = !!page.route.id?.startsWith("/edit") && !!tabManager.tab;
    const url = sessionAssets(session);
    const readFile = async (f: DroppedFiles["files"][number]) => {
      const buf = new Uint8Array(await (await fetch(url(f.id))).arrayBuffer());
      return { buf, file: new File([buf], f.name, { type: f.mime }), meta: f };
    };

    const remaining: { file: File; meta: DroppedFiles["files"][number] }[] = [];
    let openedAnyEmbedded = false;

    const others = files.filter((f) => f.mime === "application/octet-stream");
    if (others.length) await importFiles(await Promise.all(others.map(async (f) => (await readFile(f)).file)));

    for (const f of files) {
      if (f.mime === "application/octet-stream") continue;
      const { buf, file } = await readFile(f);
      const embedded = extractEmbeddedRnpf(buf, f.mime || f.name);
      if (embedded) {
        const shouldOpen =
          !inEditor ||
          window.confirm(
            `"${f.name}" contains an editable RedNotes notebook. Open it as a notebook instead of inserting it?`,
          );
        if (shouldOpen) {
          const opened = await commands.openEmbeddedNote(bytesToBase64(embedded));
          if (opened) {
            openNotes([opened]);
            openedAnyEmbedded = true;
            continue;
          }
        }
      }
      remaining.push({ file, meta: f });
    }

    if (remaining.length === 0) return;

    if (!inEditor) {
      if (!openedAnyEmbedded) {
        popupManager.add({ type: "warning", message: "Open a notebook to add images or PDFs to it." });
      }
      return;
    }

    const at = dropPoint(x, y);
    const images = remaining.filter((r) => r.meta.mime.startsWith("image/"));
    for (const [i, r] of images.entries())
      await insertImageFile(r.file, at && { x: at.x + i * STACK, y: at.y + i * STACK });

    const pdfs = remaining.filter((r) => r.meta.mime === "application/pdf");
    if (pdfs.length) {
      await pdfImport.start(pdfs[0].file);
      if (pdfs.length > 1)
        popupManager.add({ type: "info", message: "PDFs are imported one at a time: drop the others afterwards." });
    }
  } finally {
    commands.closeAssetSession(session);
  }
}

/** The drop point on the page, or undefined if it missed the canvas. */
function dropPoint(x: number, y: number): Point2D | undefined {
  const canvas = Object.values(canvasManager.layerCtx)[0]?.canvas;
  const r = canvas?.getBoundingClientRect();
  if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return;
  return canvasManager.translateToRelative(x - r.left, y - r.top);
}
