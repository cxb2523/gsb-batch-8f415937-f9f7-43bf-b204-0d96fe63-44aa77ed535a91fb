import { describe, expect, it } from "vitest";
import { parseCssColor, svgPathToPdf } from "./vectorPdf";
import { buildVectorPdf } from "./pdfWriter";
import { moveItem } from "../presets";

describe("vectorPdf helpers", () => {
  it("parses hex and rgb CSS colors", () => {
    expect(parseCssColor("#ff0080")[0]).toBeCloseTo(1);
    expect(parseCssColor("#ff0080")[1]).toBeCloseTo(0);
    expect(parseCssColor("#ff0080")[2]).toBeCloseTo(128 / 255);
    expect(parseCssColor("#0f0")).toEqual([0, 1, 0]);
    expect(parseCssColor("rgb(51, 102, 153)")[0]).toBeCloseTo(0.2);
  });

  it("converts SVG quadratic curves to PDF cubic operators", () => {
    const ops = svgPathToPdf("M 0 0 Q 3 6 6 0 Z");
    expect(ops).toContain("0 0 m");
    expect(ops).toContain("2 4 4 4 6 0 c");
    expect(ops).toContain("h");
  });

  it("writes a valid PDF 1.4 header, xref, and ExtGState blend mode", () => {
    const pdf = buildVectorPdf([
      {
        width: 200,
        height: 300,
        content: "/GS0 gs 1 1 0 rg 0 0 100 100 re f",
        images: [],
        gStates: [{ name: "GS0", fillAlpha: 0.35, blendMode: "Multiply" }],
        usesFont: true,
      },
    ]);
    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/BM /Multiply");
    expect(text).toContain("/BaseFont /Helvetica");
    expect(text).toContain("%%EOF");
  });
});

describe("moveItem", () => {
  it("reorders items without mutating the input", () => {
    const src = ["a", "b", "c", "d"];
    expect(moveItem(src, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(src, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(moveItem(src, 1, 1)).toEqual(["a", "b", "c", "d"]);
    expect(src).toEqual(["a", "b", "c", "d"]);
  });
});
