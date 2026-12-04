import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import type { ImportedMedia, ImportedPage } from "#lib/plugins/importTypes.ts";
import { toBlock, toPage } from "./importedNote";

const asset = (m: ImportedMedia) => (m.kind === "pdf" ? `pdf-${m.page}` : "img");
const template = { id: "t", name: "x", pattern: "Lined", layers: [] } as unknown as Page;

describe("toBlock", () => {
  it("keeps a stroke's ink and clamps what is out of range", () => {
    const b = toBlock(
      {
        type: "Stroke",
        points: [{ x: 0, y: 0, pressure: 0.5 }, { x: 10, y: 0, pressure: 0.7 }],
        color: "#112233",
        thickness: 2,
        opacity: 0.5,
        smoothed: true,
        thinning: 3,
      },
      asset,
    );
    expect(b).toMatchObject({ type: "Stroke", color: "#112233", thickness: 2, opacity: 0.5, smoothed: true, thinning: 1 });
  });

  it("samples a shape into a smoothed stroke with its fill", () => {
    const b = toBlock(
      {
        type: "Shape",
        shape: { kind: "polygon", corners: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] },
        color: "#000000",
        thickness: 3,
        fill: "#ff0000",
        fill_opacity: 0.1,
      },
      asset,
    );
    if (b?.type !== "Stroke") throw new Error("expected a stroke");
    expect(b.smoothed).toBe(true);
    expect(b.fill).toBe("#ff0000");
    expect(b.points[0]).toEqual(b.points[b.points.length - 1]);
  });

  it("drops blocks that cannot be drawn", () => {
    const nan = { x: Number.NaN, y: 0, pressure: 0.5 };
    expect(toBlock({ type: "Stroke", points: [nan], color: "#000000", thickness: 1 }, asset)).toBeNull();
    expect(toBlock({ type: "Stroke", points: [], color: "#000000", thickness: 1 }, asset)).toBeNull();
    expect(toBlock({ type: "Text", x: 0, y: 0, width: 10, text: "", font_size: 12, color: "#000000" }, asset)).toBeNull();
  });

  it("replaces a colour that is not #rrggbb", () => {
    const b = toBlock({ type: "Text", x: 0, y: 0, width: 10, text: "hi", font_size: 12, color: "red" }, asset);
    expect(b).toMatchObject({ color: "#000000" });
  });

  it("gives an image its stored attachment", () => {
    const media: ImportedMedia = { kind: "pdf", data: new Blob(), page: 2 };
    const b = toBlock({ type: "Image", x: 1, y: 2, width: 3, height: 4, media }, asset);
    expect(b).toMatchObject({ type: "Image", asset: "pdf-2", width: 3 });
  });
});

describe("toPage", () => {
  const page: ImportedPage = { width: 1587.4, height: 2245.04, blocks: [] };

  it("rounds the size and puts the background on a PDF layer below the ink", () => {
    const p = toPage(page, template, asset, { asset: "bg", text: "" });
    expect([p.width, p.height]).toEqual([1587, 2245]);
    expect(p.background_asset).toBe("bg");
    expect(p.pattern).toBeNull();
    expect(p.layers.map((l) => l.kind ?? "content")).toEqual(["pdf", "pattern", "content"]);
    expect(p.id).not.toBe("t");
  });

  it("has no PDF layer without a background", () => {
    const p = toPage(page, template, asset);
    expect(p.layers.map((l) => l.kind ?? "content")).toEqual(["pattern", "content"]);
    expect(p.background_asset).toBeNull();
  });
});
