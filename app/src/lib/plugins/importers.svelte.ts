import { Slot } from "#lib/slots/slots.svelte.ts";
import type { Importer } from "./importTypes.ts";

/** File importers, registered by plugins (`PluginApi.registerImporter`). */
export const importers = new Slot<Importer>();

const extension = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/** The importer that opens a file of this name, if any. */
export function importerFor(name: string): Importer | undefined {
  if (!name.includes(".")) return;
  const ext = extension(name);
  return importers.items.find((i) => i.extensions.some((e) => e.toLowerCase() === ext));
}

/** The `accept` value of a file picker for every importer (".goodnotes,..."). */
export function importAccept(): string {
  return importers.items.flatMap((i) => i.extensions.map((e) => `.${e}`)).join(",");
}
