/*
 * Embedding and extracting `.rnpf` notebook archives inside exported PNG, SVG,
 * and PDF files so an exported file can be re-opened later as an editable
 * RedNotes Plus notebook.
 *
 * - PNG: custom chunk `rnPf` inserted before `IEND`: ancillary (r), private
 *   (n) and safe to copy (f), so viewers skip it and editors keep it.
 * - SVG: `<metadata id="rednotes-rnpf">base64...</metadata>` before `</svg>`.
 * - PDF: standard PDF 1.4 `/EmbeddedFiles` stream (written by `pdfWriter.ts`),
 *   extracted by locating the `/Type /EmbeddedFile` stream whose payload starts
 *   with the ZIP magic `PK\x03\x04`.
 */

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHUNK_NAME = "rnPf";
const CHUNK_TYPE = new TextEncoder().encode(CHUNK_NAME);

// Standard IEEE 802.3 CRC32 table for PNG chunks.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(type: Uint8Array, data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < type.length; i++) c = CRC_TABLE[(c ^ type[i]) & 0xff] ^ (c >>> 8);
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIG[i]) return false;
  return true;
}

/** Inserts an ancillary `rnPf` chunk right before the PNG's `IEND` chunk. */
export function embedInPng(png: Uint8Array, rnpf: Uint8Array): Uint8Array {
  if (!isPng(png)) return png;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8;
  let iendPos = -1;
  while (pos + 12 <= png.length) {
    const len = view.getUint32(pos, false);
    const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
    if (type === "IEND") {
      iendPos = pos;
      break;
    }
    pos += 12 + len;
  }
  if (iendPos === -1) return png;

  const chunk = new Uint8Array(12 + rnpf.length);
  const cv = new DataView(chunk.buffer);
  cv.setUint32(0, rnpf.length, false);
  chunk.set(CHUNK_TYPE, 4);
  chunk.set(rnpf, 8);
  cv.setUint32(8 + rnpf.length, crc32(CHUNK_TYPE, rnpf), false);

  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, iendPos), 0);
  out.set(chunk, iendPos);
  out.set(png.subarray(iendPos), iendPos + chunk.length);
  return out;
}

/** Extracts an embedded `rnPf` chunk from a PNG, or `null` if none exists. */
export function extractFromPng(png: Uint8Array): Uint8Array | null {
  if (!isPng(png)) return null;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8;
  while (pos + 12 <= png.length) {
    const len = view.getUint32(pos, false);
    if (pos + 12 + len > png.length) break;
    const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
    if (type === CHUNK_NAME) {
      return png.slice(pos + 8, pos + 8 + len);
    }
    if (type === "IEND") break;
    pos += 12 + len;
  }
  return null;
}

/** Embeds base64 `.rnpf` bytes in an SVG `<metadata id="rednotes-rnpf">` tag. */
export function embedInSvg(svg: string, rnpfBase64: string): string {
  const close = svg.lastIndexOf("</svg>");
  if (close === -1) return svg;
  return `${svg.slice(0, close)}<metadata id="rednotes-rnpf">${rnpfBase64}</metadata>${svg.slice(close)}`;
}

/** Extracts embedded `.rnpf` bytes from an SVG string, or `null` if absent. */
export function extractFromSvg(svg: string): Uint8Array | null {
  const m = svg.match(/<metadata\s+id="rednotes-rnpf">([\s\S]*?)<\/metadata>/);
  if (!m) return null;
  try {
    return base64ToBytes(m[1]);
  } catch {
    return null;
  }
}

/**
 * Extracts an embedded `.rnpf` attachment from a PDF written by `pdfWriter.ts`
 * (or any PDF with an uncompressed `/Type /EmbeddedFile` ZIP stream).
 */
export function extractFromPdf(pdf: Uint8Array): Uint8Array | null {
  // Decode as Latin-1 so byte offsets match string indices 1:1.
  let text = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < pdf.length; i += CHUNK) {
    text += String.fromCharCode(...pdf.subarray(i, i + CHUNK));
  }
  if (!text.startsWith("%PDF-")) return null;

  let searchFrom = 0;
  while (true) {
    const idx = text.indexOf("/Type /EmbeddedFile", searchFrom);
    if (idx === -1) return null;
    searchFrom = idx + 19;

    const dictEnd = text.indexOf(">>", idx);
    if (dictEnd === -1) continue;
    const dict = text.slice(idx, dictEnd);
    const lenMatch = dict.match(/\/Length\s+(\d+)/);
    if (!lenMatch) continue;
    const streamLen = Number(lenMatch[1]);
    const streamIdx = text.indexOf("stream", dictEnd);
    if (streamIdx === -1 || streamIdx > dictEnd + 16) continue;
    let dataStart = streamIdx + 6;
    if (pdf[dataStart] === 0x0d && pdf[dataStart + 1] === 0x0a) dataStart += 2;
    else if (pdf[dataStart] === 0x0a) dataStart += 1;

    if (dataStart + streamLen > pdf.length) continue;
    // Verify ZIP magic header `PK\x03\x04` (an `.rnpf` archive is a ZIP).
    if (
      pdf[dataStart] === 0x50 &&
      pdf[dataStart + 1] === 0x4b &&
      pdf[dataStart + 2] === 0x03 &&
      pdf[dataStart + 3] === 0x04
    ) {
      return pdf.slice(dataStart, dataStart + streamLen);
    }
  }
}

/** Detects and extracts embedded `.rnpf` bytes from a PNG, SVG, or PDF file. */
export function extractEmbeddedRnpf(bytes: Uint8Array, mimeOrName: string): Uint8Array | null {
  const hint = mimeOrName.toLowerCase();
  if (hint.includes("png") || isPng(bytes)) return extractFromPng(bytes);
  if (hint.includes("pdf") || (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50)) {
    return extractFromPdf(bytes);
  }
  if (hint.includes("svg")) {
    return extractFromSvg(new TextDecoder().decode(bytes));
  }
  return null;
}
