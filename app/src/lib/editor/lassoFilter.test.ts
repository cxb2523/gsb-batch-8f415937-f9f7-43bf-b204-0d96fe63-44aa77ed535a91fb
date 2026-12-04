import { describe, expect, it } from "vitest";
import { BLOCK_TYPES, parseTypes, toggleType } from "./lassoFilter";

describe("lasso filter", () => {
  it("lists every block type", () => {
    expect(BLOCK_TYPES).toEqual(["Stroke", "Text", "Image"]);
  });

  it("switches a type off and on again, in a fixed order", () => {
    const off = toggleType(BLOCK_TYPES, "Text");
    expect(off).toEqual(["Stroke", "Image"]);
    expect(toggleType(off, "Text")).toEqual(["Stroke", "Text", "Image"]);
  });

  it("keeps the last type on", () => {
    expect(toggleType(["Image"], "Image")).toEqual(["Image"]);
  });

  it("parses a saved filter", () => {
    expect(parseTypes(["Image", "Stroke"])).toEqual(["Stroke", "Image"]);
    expect(parseTypes(["Stroke", "Audio"])).toEqual(["Stroke"]);
    expect(parseTypes([])).toBeUndefined();
    expect(parseTypes("Stroke")).toBeUndefined();
  });
});
