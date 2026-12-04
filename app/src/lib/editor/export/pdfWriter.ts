/*
 * Minimal PDF 1.4 writer supporting both vector pages (paths, text, ExtGState
 * opacity/blend modes, embedded JPEG/alpha images) and raster pages, plus
 * optional PDF 1.4 `/EmbeddedFiles` attachments (used to embed editable `.rnpf`
 * data inside exported PDFs).
 */

export interface PdfPage {
  /** JPEG file bytes. */
  jpeg: Uint8Array;
  /** Image size in pixels. */
  pixelWidth: number;
  pixelHeight: number;
  /** Page size in PDF points (1/72 inch). */
  width: number;
  height: number;
}

export interface PdfImageXObject {
  /** Resource name without leading slash, e.g. "Im0". */
  name: string;
  jpeg: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  /** Optional 8-bit grayscale alpha mask (pixelWidth * pixelHeight bytes). */
  alpha?: Uint8Array;
}

export interface PdfExtGState {
  /** Resource name without leading slash, e.g. "GS0". */
  name: string;
  fillAlpha?: number;
  strokeAlpha?: number;
  blendMode?: "Normal" | "Multiply" | "Screen";
}

/**
 * A transparency group: content drawn on its own (isolated) and then onto
 * the page, so blend modes inside it see only the group's own content.
 */
export interface PdfForm {
  /** Resource name without leading slash, e.g. "Fm0". */
  name: string;
  /** [x0 y0 x1 y1] in the user space where it is painted. */
  bbox: [number, number, number, number];
  content: string;
}

export interface VectorPdfPage {
  /** Page size in PDF points (1/72 inch). */
  width: number;
  height: number;
  /** PDF content stream operators (ASCII/Latin-1). */
  content: string;
  images: PdfImageXObject[];
  gStates: PdfExtGState[];
  forms?: PdfForm[];
  usesFont?: boolean;
}

export interface PdfEmbeddedFile {
  /** File name shown in PDF readers, e.g. "Note.rnpf". */
  name: string;
  bytes: Uint8Array;
}

function pdfStringEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Encodes a string as Latin-1 bytes (1 byte per char 0..255) for PDF content streams. */
function latin1Bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

class PdfBuilder {
  #enc = new TextEncoder();
  #chunks: Uint8Array[] = [];
  #offsets: number[] = [0]; // 1-indexed
  #length = 0;
  #nextId = 1;

  constructor() {
    // Header; the binary comment tells transfer tools the file is not text.
    this.push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  }

  alloc(): number {
    return this.#nextId++;
  }

  push(data: string | Uint8Array) {
    const bytes = typeof data === "string" ? this.#enc.encode(data) : data;
    this.#chunks.push(bytes);
    this.#length += bytes.length;
  }

  object(id: number, body: () => void) {
    this.#offsets[id] = this.#length;
    this.push(`${id} 0 obj\n`);
    body();
    this.push("\nendobj\n");
  }

  finish(catalogId: number): Uint8Array {
    const count = this.#nextId;
    const xref = this.#length;
    this.push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let id = 1; id < count; id++) {
      this.push(`${String(this.#offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`);
    }
    this.push(`trailer\n<< /Size ${count} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const out = new Uint8Array(this.#length);
    let at = 0;
    for (const c of this.#chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}

const num = (n: number) => +n.toFixed(3);

function writeEmbeddedFile(b: PdfBuilder, file: PdfEmbeddedFile): number {
  const streamId = b.alloc();
  const specId = b.alloc();
  b.object(streamId, () => {
    b.push(
      `<< /Type /EmbeddedFile /Subtype /application#2Foctet-stream /Length ${file.bytes.length} >>\nstream\n`,
    );
    b.push(file.bytes);
    b.push("\nendstream");
  });
  const escaped = pdfStringEscape(file.name);
  b.object(specId, () => {
    b.push(`<< /Type /Filespec /F (${escaped}) /UF (${escaped}) /EF << /F ${streamId} 0 R >> >>`);
  });
  return specId;
}

/** Builds a raster-JPEG PDF (one image per page). */
export function buildPdf(pages: PdfPage[], embeddedFile?: PdfEmbeddedFile): Uint8Array {
  const vectorPages: VectorPdfPage[] = pages.map((p) => ({
    width: p.width,
    height: p.height,
    content: `q ${num(p.width)} 0 0 ${num(p.height)} 0 0 cm /Im0 Do Q`,
    images: [{ name: "Im0", jpeg: p.jpeg, pixelWidth: p.pixelWidth, pixelHeight: p.pixelHeight }],
    gStates: [],
  }));
  return buildVectorPdf(vectorPages, embeddedFile);
}

/** Builds a vector PDF 1.4 document with optional embedded `.rnpf` attachment. */
export function buildVectorPdf(pages: VectorPdfPage[], embeddedFile?: PdfEmbeddedFile): Uint8Array {
  const b = new PdfBuilder();
  const catalogId = b.alloc();
  const pagesId = b.alloc();
  const fontId = pages.some((p) => p.usesFont) ? b.alloc() : null;
  const pageIds = pages.map(() => b.alloc());

  const fsId = embeddedFile ? writeEmbeddedFile(b, embeddedFile) : null;

  b.object(catalogId, () => {
    const names =
      fsId && embeddedFile
        ? ` /Names << /EmbeddedFiles << /Names [(${pdfStringEscape(embeddedFile.name)}) ${fsId} 0 R] >> >>`
        : "";
    b.push(`<< /Type /Catalog /Pages ${pagesId} 0 R${names} >>`);
  });

  b.object(pagesId, () => {
    b.push(
      `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`,
    );
  });

  if (fontId !== null) {
    b.object(fontId, () => {
      b.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`);
    });
  }

  pages.forEach((p, i) => {
    const pageId = pageIds[i];
    const contentId = b.alloc();

    const imageRefs: string[] = [];
    for (const img of p.images) {
      let smaskId: number | null = null;
      if (img.alpha) {
        smaskId = b.alloc();
        b.object(smaskId, () => {
          b.push(
            `<< /Type /XObject /Subtype /Image /Width ${img.pixelWidth} /Height ${img.pixelHeight} ` +
              `/ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${img.alpha!.length} >>\nstream\n`,
          );
          b.push(img.alpha!);
          b.push("\nendstream");
        });
      }
      const imgId = b.alloc();
      b.object(imgId, () => {
        const smask = smaskId !== null ? ` /SMask ${smaskId} 0 R` : "";
        b.push(
          `<< /Type /XObject /Subtype /Image /Width ${img.pixelWidth} /Height ${img.pixelHeight} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode${smask} /Length ${img.jpeg.length} >>\nstream\n`,
        );
        b.push(img.jpeg);
        b.push("\nendstream");
      });
      imageRefs.push(`/${img.name} ${imgId} 0 R`);
    }

    const gsRefs: string[] = [];
    for (const gs of p.gStates) {
      const gsId = b.alloc();
      const parts = ["/Type /ExtGState"];
      if (gs.fillAlpha !== undefined) parts.push(`/ca ${num(gs.fillAlpha)}`);
      if (gs.strokeAlpha !== undefined) parts.push(`/CA ${num(gs.strokeAlpha)}`);
      if (gs.blendMode) parts.push(`/BM /${gs.blendMode}`);
      b.object(gsId, () => b.push(`<< ${parts.join(" ")} >>`));
      gsRefs.push(`/${gs.name} ${gsId} 0 R`);
    }

    // Forms use the page's images, states and font, so share its resources.
    const shared = (xobjects: string[]) => {
      const r: string[] = [];
      if (fontId !== null && p.usesFont) r.push(`/Font << /F1 ${fontId} 0 R >>`);
      if (xobjects.length) r.push(`/XObject << ${xobjects.join(" ")} >>`);
      if (gsRefs.length) r.push(`/ExtGState << ${gsRefs.join(" ")} >>`);
      return `<< ${r.join(" ")} >>`;
    };

    const formRefs: string[] = [];
    for (const form of p.forms ?? []) {
      const formId = b.alloc();
      const bytes = latin1Bytes(form.content);
      const [x0, y0, x1, y1] = form.bbox.map(num);
      b.object(formId, () => {
        b.push(
          `<< /Type /XObject /Subtype /Form /BBox [${x0} ${y0} ${x1} ${y1}] ` +
            `/Group << /S /Transparency /I true /K false >> /Resources ${shared(imageRefs)} ` +
            `/Length ${bytes.length} >>\nstream\n`,
        );
        b.push(bytes);
        b.push("\nendstream");
      });
      formRefs.push(`/${form.name} ${formId} 0 R`);
    }

    const streamBytes = latin1Bytes(p.content);
    b.object(contentId, () => {
      b.push(`<< /Length ${streamBytes.length} >>\nstream\n`);
      b.push(streamBytes);
      b.push("\nendstream");
    });

    const resources = shared([...imageRefs, ...formRefs]);

    const w = num(p.width);
    const h = num(p.height);
    b.object(pageId, () => {
      b.push(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${w} ${h}] ` +
          `/Resources ${resources} /Contents ${contentId} 0 R >>`,
      );
    });
  });

  return b.finish(catalogId);
}
