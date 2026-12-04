import { invalidateInk } from "./scheduler";

/*
 * Decoded <img> elements for note assets, keyed by their URL: the same
 * asset id has a different URL in every note's session (and a data URL in
 * export), and a URL's data never changes, so entries never go stale.
 *
 * A decoded slide is width × height × 4 bytes (about 6 MB for a 1700 × 960
 * render), so the cache keeps only the most recently used ones. Evicting is
 * cheap: the image is reloaded from its URL (served from the note's file)
 * when it is needed again. Map order is insertion order, so re-inserting on
 * use keeps the least recently used entry first.
 */

const images = new Map<string, HTMLImageElement>();
const LIMIT = 48;

function touch(src: string, img: HTMLImageElement) {
  images.delete(src);
  images.set(src, img);
}

/**
 * Returns the decoded image if it is ready, otherwise starts loading it and
 * returns `undefined`. A redraw is requested once it finishes.
 */
export function getImage(src: string | undefined): HTMLImageElement | undefined {
  if (!src) return undefined;

  let img = images.get(src);
  if (img) {
    touch(src, img);
  } else {
    while (images.size >= LIMIT) images.delete(images.keys().next().value!);
    img = new Image();
    // Served from another origin (the rnasset scheme); without CORS the
    // canvases drawing it could no longer be exported.
    img.crossOrigin = "anonymous";
    img.onload = () => invalidateInk();
    // Evict failed loads so a transient error does not stick forever.
    img.onerror = () => {
      if (images.get(src) === img) images.delete(src);
    };
    img.src = src;
    images.set(src, img);
  }

  return img.complete && img.naturalWidth > 0 ? img : undefined;
}

/** Resolves once the image is decoded, for one-off renders like export. */
export async function loadImage(src: string | undefined): Promise<HTMLImageElement | undefined> {
  if (!src) return undefined;
  getImage(src);
  const img = images.get(src);
  if (!img) return undefined;
  try {
    await img.decode();
    return img;
  } catch {
    if (images.get(src) === img) images.delete(src);
    return undefined;
  }
}
