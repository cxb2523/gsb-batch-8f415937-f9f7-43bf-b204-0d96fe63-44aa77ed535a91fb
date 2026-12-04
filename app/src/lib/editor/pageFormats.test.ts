import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import {
  detectFormat,
  ENDLESS_GROW_MARGIN,
  endlessBounds,
  endlessMinHeight,
  formatSize,
  isEndless,
  isFreeInfinite,
  isInfinite,
  PAGE_FORMATS,
  pageExtent,
  pageRect,
  sheetBounds,
} from "./pageFormats";

function makePage(width: number, height: number, y?: number): Page {
  return {
    id: "p1",
    section: null,
    name: "Page 1",
    width,
    height,
    pattern: null,
    pattern_scale: 48,
    pattern_color: "#dddddd",
    background_color: "#ffffff",
    background_asset: null,
    regions: [],
    layers: [
      {
        id: "l1",
        name: "Layer 1",
        visible: true,
        locked: false,
        blocks:
          y === undefined
            ? []
            : [
                {
                  type: "Stroke",
                  id: "s1",
                  color: "#000000",
                  thickness: 4,
                  opacity: 1,
                  points: [
                    { x: 100, y, pressure: 0.5 },
                    { x: 200, y: y + 10, pressure: 0.5 },
                  ],
                },
              ],
      },
    ],
  };
}

describe("pageFormats endless vertical page", () => {
  const endlessFmt = PAGE_FORMATS.find((f) => f.id === "endless")!;

  it("distinguishes fixed, endless vertical, and 2D infinite pages", () => {
    const fixed = makePage(1587, 2245);
    const endless = makePage(1587, -1);
    const free = makePage(-1, -1);

    expect(isEndless(fixed)).toBe(false);
    expect(isEndless(endless)).toBe(true);
    expect(isEndless(free)).toBe(false);

    expect(isFreeInfinite(fixed)).toBe(false);
    expect(isFreeInfinite(endless)).toBe(false);
    expect(isFreeInfinite(free)).toBe(true);

    expect(isInfinite(fixed)).toBe(false);
    expect(isInfinite(endless)).toBe(true);
    expect(isInfinite(free)).toBe(true);
  });

  it("formats and detects portrait and landscape endless widths", () => {
    const portrait = formatSize(endlessFmt, "portrait");
    const landscape = formatSize(endlessFmt, "landscape");
    expect(portrait.height).toBe(-1);
    expect(landscape.height).toBe(-1);
    expect(landscape.width).toBeGreaterThan(portrait.width);

    expect(detectFormat(portrait)).toEqual({ format: endlessFmt, orientation: "portrait" });
    expect(detectFormat(landscape)).toEqual({ format: endlessFmt, orientation: "landscape" });
  });

  it("grows downward with content and keeps a minimum A4-ratio sheet when empty", () => {
    const empty = makePage(1587, -1);
    expect(pageRect(empty)).toBeNull();
    expect(endlessBounds(empty, ENDLESS_GROW_MARGIN).height).toBe(endlessMinHeight(1587));
    expect(sheetBounds(empty, ENDLESS_GROW_MARGIN)?.width).toBe(1587);

    const tall = makePage(1587, -1, 3000);
    const grown = endlessBounds(tall, ENDLESS_GROW_MARGIN);
    expect(grown.min).toEqual({ x: 0, y: 0 });
    expect(grown.width).toBe(1587);
    expect(grown.height).toBeGreaterThan(3000 + ENDLESS_GROW_MARGIN);
    expect(pageExtent(tall)?.height).toBe(grown.height);

    // Live stroke drawing near the bottom expands the sheet immediately.
    expect(endlessBounds(empty, ENDLESS_GROW_MARGIN, true, 2500).height).toBe(2500 + ENDLESS_GROW_MARGIN);
  });
});
