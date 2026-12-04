import type { Layer, LayerKind } from "#lib/tauri/bindings.ts";

/** Normalises a layer's kind (`undefined` / `null` means regular content). */
export function layerKind(l: Pick<Layer, "kind">): LayerKind {
  return l.kind ?? "content";
}

export const isContentLayer = (l: Pick<Layer, "kind">): boolean => layerKind(l) === "content";
export const isPatternLayer = (l: Pick<Layer, "kind">): boolean => layerKind(l) === "pattern";
export const isPdfLayer = (l: Pick<Layer, "kind">): boolean => layerKind(l) === "pdf";

export const hasPatternLayer = (layers: Pick<Layer, "kind">[]): boolean => layers.some(isPatternLayer);
export const hasPdfLayer = (layers: Pick<Layer, "kind">[]): boolean => layers.some(isPdfLayer);

/** Index of the first drawable content layer, or -1 if none exists. */
export function firstContentLayerIndex(layers: Pick<Layer, "kind">[]): number {
  return layers.findIndex(isContentLayer);
}

/** Creates a page-pattern ("Background") layer. */
export function makePatternLayer(name = "Background"): Layer {
  return {
    id: crypto.randomUUID(),
    blocks: [],
    visible: true,
    locked: true,
    name,
    kind: "pattern",
  };
}

/** Creates an imported-PDF ("PDF") layer. */
export function makePdfLayer(name = "PDF"): Layer {
  return {
    id: crypto.randomUUID(),
    blocks: [],
    visible: true,
    locked: true,
    name,
    kind: "pdf",
  };
}

/** Creates a regular content layer (e.g. "Attachments"). */
export function makeContentLayer(name: string): Layer {
  return {
    id: crypto.randomUUID(),
    blocks: [],
    visible: true,
    locked: false,
    name,
  };
}
