import { describe, expect, test } from "vitest";
import type { Page, Point } from "#lib/tauri/bindings.ts";
import { boundsFromRect } from "#lib/util/canvasBounds.ts";
import type { StrokeBlock } from "../blocks";
import { fillPathData } from "../fills";
import { drawnPoints, strokeToPath } from "../svg";
import { areaToSvg } from "./svg";

// A stroke as the pen reports it on a 150% screen: rounded to whole device
// pixels (2/3 CSS px), which makes a one-pixel staircase.
const Q = 2 / 3;
const staircase: Point[] = Array.from({ length: 80 }, (_, i) => {
  const t = i / 79;
  return {
    x: Math.round((t * 60) / Q) * Q,
    y: Math.round((Math.sin(t * Math.PI) * 15) / Q) * Q + 100,
    pressure: 0.5,
  };
});

const inkStroke: StrokeBlock = {
  type: "Stroke",
  id: "ink",
  color: "#1a1a1a",
  thickness: 4,
  opacity: 1,
  points: staircase,
};

const filledLoop: StrokeBlock = {
  ...inkStroke,
  id: "loop",
  opacity: 0.4,
  fill: "#89b4fa",
  fill_opacity: 0.35,
};

const page: Page = {
  id: "p1",
  section: null,
  name: "Page 1",
  width: 794,
  height: 1123,
  pattern: "Lines",
  pattern_scale: 24,
  pattern_color: "#dddddd",
  background_color: "#ffffff",
  background_asset: null,
  regions: [],
  layers: [
    {
      id: "l",
      name: "Layer 1",
      visible: true,
      locked: false,
      blocks: [
        {
          type: "Stroke",
          id: "s",
          color: "#ff0000",
          thickness: 4,
          opacity: 0.35,
          points: [
            { x: 10, y: 10, pressure: 0.5 },
            { x: 50, y: 50, pressure: 0.5 },
          ],
        },
        { type: "Text", id: "t", x: 0, y: 0, width: 300, text: "a < b & c", font_size: 16, color: "#000000" },
      ],
    },
  ],
};

describe("areaToSvg", () => {
  const area = boundsFromRect(0, 0, 100, 200);

  test("sizes the document to the area and clips to the sheet", () => {
    const svg = areaToSvg(page, () => undefined, area);
    expect(svg).toContain('width="100" height="200" viewBox="0 0 100 200"');
    expect(svg).toContain('clip-path="url(#sheet)"');
    expect(svg).toContain('fill="url(#paper)"');
  });

  test("keeps highlighter opacity and escapes text", () => {
    const svg = areaToSvg(page, () => undefined, area);
    expect(svg).toContain('fill-opacity="0.35"');
    expect(svg).toContain("a &lt; b &amp; c");
  });

  test("without paper and filtered to a selection", () => {
    const svg = areaToSvg(page, () => undefined, area, { paper: false, only: new Set(["t"]) });
    expect(svg).not.toContain("url(#paper)");
    expect(svg).not.toContain("<path");
    expect(svg).toContain("<text");
  });

  test("is well-formed XML", () => {
    const svg = areaToSvg(page, () => undefined, area);
    const opens = (svg.match(/<(svg|g|text|defs|pattern|clipPath)\b/g) ?? []).length;
    const closes = (svg.match(/<\/(svg|g|text|defs|pattern|clipPath)>/g) ?? []).length;
    expect(opens).toBe(closes);
  });

  test("honors explicit size, escapes image href, and draws dateLabel", () => {
    const withImg: Page = {
      ...page,
      layers: [
        {
          ...page.layers[0],
          blocks: [{ type: "Image", id: "i", x: 0, y: 0, width: 10, height: 10, asset: "a" }],
        },
      ],
    };
    const svg = areaToSvg(withImg, () => 'data:image/png;x="y"&z', area, {
      size: { width: 50, height: 100 },
      dateLabel: "28 Nov",
    });
    expect(svg).toContain('width="50" height="100" viewBox="0 0 100 200"');
    expect(svg).toContain('href="data:image/png;x=&quot;y&quot;&amp;z"');
    expect(svg).toContain(">28 Nov</text>");
  });

  test("renders weekly planner labels and handles endless vertical pages", () => {
    const weekly: Page = { ...page, pattern: "Weekly" };
    const weeklySvg = areaToSvg(weekly, () => undefined, boundsFromRect(0, 0, 794, 1123));
    expect(weeklySvg).toContain(">Monday</text>");
    expect(weeklySvg).toContain(">Notes</text>");
    expect(weeklySvg).not.toContain("url(#paper)");

    const endless: Page = { ...page, width: 1587, height: -1, pattern: "Margin" };
    const endlessSvg = areaToSvg(endless, () => undefined, boundsFromRect(0, 0, 1587, 3000));
    expect(endlessSvg).toContain('clip-path="url(#sheet)"');
    expect(endlessSvg).toContain('y2="3000"');
  });

  test("draws a stroke with the same path the canvas uses", () => {
    const inked: Page = { ...page, layers: [{ ...page.layers[0], blocks: [inkStroke] }] };
    const svg = areaToSvg(inked, () => undefined, boundsFromRect(0, 0, 100, 200));
    // `strokeToPath` is what the canvas's Path2D cache is filled from.
    expect(svg).toContain(`d="${strokeToPath(inkStroke)}"`);
    // The stored input stays untouched: the staircase is smoothed at render time.
    expect(inkStroke.points.some((p, i) => p.x !== staircase[i].x || p.y !== staircase[i].y)).toBe(false);
  });

  test("fills a stroke along the same smoothed points as its outline", () => {
    const filled: Page = { ...page, layers: [{ ...page.layers[0], blocks: [filledLoop] }] };
    const svg = areaToSvg(filled, () => undefined, boundsFromRect(0, 0, 100, 200));
    expect(svg).toContain(`d="${fillPathData(drawnPoints(filledLoop))}"`);
    expect(svg).not.toContain(`d="${fillPathData(filledLoop.points)}"`);
  });
});
