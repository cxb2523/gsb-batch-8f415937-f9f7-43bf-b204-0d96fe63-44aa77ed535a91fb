import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  bytesToBase64,
  embedInPng,
  embedInSvg,
  extractEmbeddedRnpf,
  extractFromPdf,
  extractFromPng,
  extractFromSvg,
} from "./embed";
import { buildVectorPdf } from "./pdfWriter";

// Minimal valid 1x1 PNG (signature + IHDR + IDAT + IEND).
const MINIMAL_PNG = base64ToBytes(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
);

// Fake ZIP payload starting with PK\x03\x04 (matches .rnpf magic).
const FAKE_RNPF = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]);

describe("embed .rnpf in exports", () => {
  it("round-trips through PNG ancillary rnPf chunk", () => {
    const embedded = embedInPng(MINIMAL_PNG, FAKE_RNPF);
    expect(embedded.length).toBe(MINIMAL_PNG.length + 12 + FAKE_RNPF.length);
    expect(extractFromPng(embedded)).toEqual(FAKE_RNPF);
    expect(extractEmbeddedRnpf(embedded, "image/png")).toEqual(FAKE_RNPF);
    expect(extractFromPng(MINIMAL_PNG)).toBeNull();
  });

  it("round-trips through SVG metadata tag", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>';
    const embedded = embedInSvg(svg, bytesToBase64(FAKE_RNPF));
    expect(embedded).toContain('<metadata id="rednotes-rnpf">');
    expect(extractFromSvg(embedded)).toEqual(FAKE_RNPF);
    expect(extractEmbeddedRnpf(new TextEncoder().encode(embedded), "note.svg")).toEqual(FAKE_RNPF);
    expect(extractFromSvg(svg)).toBeNull();
  });

  it("round-trips through PDF /EmbeddedFiles stream", () => {
    const pdf = buildVectorPdf(
      [{ width: 595, height: 842, content: "1 1 1 rg 0 0 595 842 re f", images: [], gStates: [] }],
      { name: "Lecture.rnpf", bytes: FAKE_RNPF },
    );
    expect(extractFromPdf(pdf)).toEqual(FAKE_RNPF);
    expect(extractEmbeddedRnpf(pdf, "application/pdf")).toEqual(FAKE_RNPF);

    const plainPdf = buildVectorPdf([
      { width: 595, height: 842, content: "1 1 1 rg 0 0 595 842 re f", images: [], gStates: [] },
    ]);
    expect(extractFromPdf(plainPdf)).toBeNull();
  });
});
