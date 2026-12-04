import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import type { ImageBlock } from "./blocks";
import { applyImageCrop, applyPagePdfCrop, isFullCrop, normalizeCrop, uncroppedRect } from "./crop";

const baseImg: ImageBlock = {
  type: "Image",
  id: "crop-img-1",
  asset: "a1",
  x: 100,
  y: 200,
  width: 400,
  height: 200,
};

describe("crop helpers", () => {
  it("normalises crop rects and drops full-frame crops to null", () => {
    expect(isFullCrop(null)).toBe(true);
    expect(isFullCrop({ x: 0, y: 0, width: 1, height: 1 })).toBe(true);
    expect(normalizeCrop({ x: 0, y: 0, width: 1, height: 1 })).toBeNull();
    expect(normalizeCrop({ x: -0.2, y: 0.1, width: 0.5, height: 2 })).toEqual({
      x: 0,
      y: 0.1,
      width: 0.5,
      height: 0.9,
    });
  });

  it("crops an image in place and restores the exact original rect on reset", () => {
    const cropped = applyImageCrop(baseImg, { x: 0.25, y: 0.5, width: 0.5, height: 0.5 });
    expect(cropped.id).not.toBe(baseImg.id);
    expect(cropped.x).toBeCloseTo(200);
    expect(cropped.y).toBeCloseTo(300);
    expect(cropped.width).toBeCloseTo(200);
    expect(cropped.height).toBeCloseTo(100);
    expect(cropped.crop).toEqual({ x: 0.25, y: 0.5, width: 0.5, height: 0.5 });

    // Re-cropping to full restores exact original bounds.
    const full = uncroppedRect(cropped, cropped.crop);
    expect(full.x).toBeCloseTo(100);
    expect(full.y).toBeCloseTo(200);
    expect(full.width).toBeCloseTo(400);
    expect(full.height).toBeCloseTo(200);

    const reset = applyImageCrop(cropped, null);
    expect(reset.crop).toBeUndefined();
    expect(reset.x).toBeCloseTo(100);
    expect(reset.y).toBeCloseTo(200);
    expect(reset.width).toBeCloseTo(400);
    expect(reset.height).toBeCloseTo(200);
  });

  it("crops a PDF page, adjusts page dimensions, and keeps annotations aligned", () => {
    const page: Page = {
      id: "crop-page-1",
      name: "Slide 1",
      width: 1000,
      height: 800,
      pattern: null,
      pattern_scale: 48,
      background_color: "#ffffff",
      pattern_color: "#dddddd",
      background_asset: "pdf-a1",
      regions: [],
      section: null,
      layers: [
        {
          id: "l1",
          name: "Layer 1",
          visible: true,
          locked: false,
          blocks: [
            {
              type: "Stroke",
              id: "crop-s1",
              color: "#000000",
              thickness: 4,
              opacity: 1,
              points: [{ x: 300, y: 250, pressure: 0.5 }],
            },
          ],
        },
      ],
    };

    const cropped = applyPagePdfCrop(page, { x: 0.1, y: 0.2, width: 0.8, height: 0.6 });
    expect(cropped.width).toBeCloseTo(800);
    expect(cropped.height).toBeCloseTo(480);
    expect(cropped.background_crop).toEqual({ x: 0.1, y: 0.2, width: 0.8, height: 0.6 });
    // Stroke shifted by (-100, -160) so it stays on the exact same PDF feature.
    const s = cropped.layers[0].blocks[0];
    expect(s.type === "Stroke" && s.points[0].x).toBeCloseTo(200);
    expect(s.type === "Stroke" && s.points[0].y).toBeCloseTo(90);

    // Resetting restores original dimensions and shifts the stroke back.
    const reset = applyPagePdfCrop(cropped, null);
    expect(reset.background_crop).toBeUndefined();
    expect(reset.width).toBeCloseTo(1000);
    expect(reset.height).toBeCloseTo(800);
    const sBack = reset.layers[0].blocks[0];
    expect(sBack.type === "Stroke" && sBack.points[0].x).toBeCloseTo(300);
    expect(sBack.type === "Stroke" && sBack.points[0].y).toBeCloseTo(250);
  });
});
