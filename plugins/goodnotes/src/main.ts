import type { ImportedNote } from "../../../app/src/lib/plugins/importTypes.ts";
import type { PluginApi } from "../../../app/src/lib/plugins/plugins.ts";
import { convert } from "./convert.ts";
import { readNotebook } from "./goodnotes.ts";
import { Zip } from "./zip.ts";

/** Reads a `.goodnotes` file into a notebook for the app. */
export async function importGoodNotes(data: Uint8Array): Promise<ImportedNote> {
  const zip = new Zip(data);
  const nb = await readNotebook(zip);

  // Only the attachments the pages use, each read once.
  const used = new Set<string>();
  for (const p of nb.pages) {
    if (p.paperPdf) used.add(p.paperPdf);
    for (const e of p.elements) if (e.type === "image") used.add(e.attachment);
  }
  const files = new Map<string, Blob>();
  for (const id of used) {
    const path = nb.attachments.get(id) ?? `attachments/${id}`;
    if (!zip.has(path)) continue; // shown without it rather than not at all
    const bytes = await zip.read(path);
    files.set(id, new Blob([bytes], { type: mime(bytes) }));
  }
  return convert(nb, (id) => files.get(id));
}

/** GoodNotes does not record attachment types; their first bytes tell. */
function mime(b: Uint8Array): string {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  return "application/octet-stream";
}

export default function activate(api: PluginApi) {
  api.registerImporter({
    id: "goodnotes",
    label: "GoodNotes notebook",
    extensions: ["goodnotes"],
    import: async (file) => importGoodNotes(new Uint8Array(await file.arrayBuffer())),
  });
}
