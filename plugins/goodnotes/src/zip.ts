/*
 * Just enough of a zip reader for a notebook: the central directory, and
 * stored or deflated entries (the browser inflates them).
 */

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

const fail = (what: string): never => {
  throw new Error(`not a readable zip file (${what})`);
};

export class Zip {
  readonly entries = new Map<string, ZipEntry>();

  constructor(private readonly data: Uint8Array) {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    // The end record is the last thing in the file, before a comment of up to 64 KiB.
    let eocd = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
      if (v.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) fail("no end record");
    const count = v.getUint16(eocd + 10, true);
    let p = v.getUint32(eocd + 16, true);
    for (let n = 0; n < count; n++) {
      if (p + 46 > data.length || v.getUint32(p, true) !== 0x02014b50) fail("directory");
      const nameLen = v.getUint16(p + 28, true);
      const extraLen = v.getUint16(p + 30, true);
      const commentLen = v.getUint16(p + 32, true);
      const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + nameLen));
      this.entries.set(name, {
        name,
        method: v.getUint16(p + 10, true),
        compressedSize: v.getUint32(p + 20, true),
        size: v.getUint32(p + 24, true),
        offset: v.getUint32(p + 42, true),
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  async read(name: string): Promise<Uint8Array> {
    const e = this.entries.get(name) ?? fail(`missing "${name}"`);
    const v = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength);
    if (v.getUint32(e.offset, true) !== 0x04034b50) fail(`entry "${name}"`);
    const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
    const raw = this.data.subarray(start, start + e.compressedSize);
    if (raw.length !== e.compressedSize) fail(`entry "${name}" is cut off`);
    if (e.method === 0) return raw;
    if (e.method !== 8) fail(`compression method ${e.method}`);
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    if (out.length !== e.size) fail(`entry "${name}" has the wrong size`);
    return out;
  }
}
