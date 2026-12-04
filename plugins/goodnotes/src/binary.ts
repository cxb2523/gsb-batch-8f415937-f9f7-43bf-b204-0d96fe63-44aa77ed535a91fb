/*
 * The encodings a GoodNotes notebook is built from (see the format notes in
 * FORMAT.md): protobuf without a schema, varint-delimited record streams,
 * Apple's LZ4 block stream ("bv41") and "tpl" binary images.
 */

// ------------------------------------------------------------- protobuf

/** A decoded field: varint as a number, 32/64-bit and length-delimited fields as bytes. */
export type PbValue = number | Uint8Array;
/** Field number -> values in order (a field may repeat). */
export type Pb = Map<number, PbValue[]>;

const fail = (what: string): never => {
  throw new Error(`damaged notebook (${what})`);
};

/** Reads a varint at `i`; returns [value, next index]. Above 2^53 it loses precision, which no field used here needs. */
export function varint(b: Uint8Array, i: number): [number, number] {
  let value = 0;
  let scale = 1;
  for (;;) {
    if (i >= b.length) fail("varint runs past the end");
    const c = b[i++];
    value += (c & 0x7f) * scale;
    if (c < 0x80) return [value, i];
    scale *= 128;
    if (scale > 2 ** 70) fail("varint too long");
  }
}

/** One protobuf message, without a schema. */
export function pb(b: Uint8Array): Pb {
  const out: Pb = new Map();
  let i = 0;
  while (i < b.length) {
    const [key, next] = varint(b, i);
    i = next;
    const field = Math.floor(key / 8);
    let v: PbValue;
    switch (key & 7) {
      case 0:
        [v, i] = varint(b, i);
        break;
      case 1:
        v = b.subarray(i, (i += 8));
        break;
      case 2: {
        const [len, start] = varint(b, i);
        if (start + len > b.length) fail("field runs past the end");
        v = b.subarray(start, (i = start + len));
        break;
      }
      case 5:
        v = b.subarray(i, (i += 4));
        break;
      default:
        return fail(`wire type ${key & 7}`);
    }
    if (i > b.length) fail("field runs past the end");
    const list = out.get(field);
    if (list) list.push(v);
    else out.set(field, [v]);
  }
  return out;
}

/** A stream of `varint length` + message records. */
export function delimited(b: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < b.length) {
    const [len, start] = varint(b, i);
    if (start + len > b.length) fail("record runs past the end");
    out.push(b.subarray(start, (i = start + len)));
  }
  return out;
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function bytes(m: Pb | undefined, f: number): Uint8Array | undefined {
  const v = m?.get(f)?.[0];
  return v instanceof Uint8Array ? v : undefined;
}

export function num(m: Pb | undefined, f: number, fallback = 0): number {
  const v = m?.get(f)?.[0];
  return typeof v === "number" ? v : fallback;
}

export function str(m: Pb | undefined, f: number): string {
  const v = bytes(m, f);
  return v ? new TextDecoder().decode(v) : "";
}

export function sub(m: Pb | undefined, f: number): Pb | undefined {
  const v = bytes(m, f);
  return v ? pb(v) : undefined;
}

export function f32(m: Pb | undefined, f: number, fallback = 0): number {
  const v = bytes(m, f);
  return v?.length === 4 ? view(v).getFloat32(0, true) : fallback;
}

export function f64(m: Pb | undefined, f: number): number | undefined {
  const v = bytes(m, f);
  return v?.length === 8 ? view(v).getFloat64(0, true) : undefined;
}

// ------------------------------------------------------------------ LZ4

/** One raw LZ4 block (no frame header) of known decompressed size. */
export function lz4Block(src: Uint8Array, size: number): Uint8Array {
  const dst = new Uint8Array(size);
  let i = 0;
  let o = 0;
  const length = (n: number) => {
    if (n !== 15) return n;
    let b: number;
    do {
      if (i >= src.length) fail("LZ4 length");
      b = src[i++];
      n += b;
    } while (b === 255);
    return n;
  };
  while (i < src.length) {
    const token = src[i++];
    const lit = length(token >> 4);
    if (i + lit > src.length || o + lit > size) fail("LZ4 literals");
    dst.set(src.subarray(i, i + lit), o);
    i += lit;
    o += lit;
    if (i >= src.length) break; // the last sequence has literals only
    const offset = src[i] | (src[i + 1] << 8);
    i += 2;
    const len = length(token & 15) + 4;
    if (offset === 0 || offset > o || o + len > size) fail("LZ4 match");
    // Byte by byte: a match may overlap the bytes it is copying.
    for (let k = 0; k < len; k++) dst[o + k] = dst[o - offset + k];
    o += len;
  }
  if (o !== size) fail("LZ4 size");
  return dst;
}

const magic = (b: Uint8Array, i: number) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);

/** Apple's LZ4 stream: `bv41` (compressed), `bv4-` (stored) blocks, ended by `bv4$`. */
export function bv41(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let i = 0;
  while (i + 4 <= b.length) {
    const m = magic(b, i);
    const v = view(b.subarray(i));
    if (m === "bv4$") {
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) out.set(p, (o += p.length) - p.length);
      return out;
    }
    if (m === "bv41") {
      const size = v.getUint32(4, true);
      const csize = v.getUint32(8, true);
      parts.push(lz4Block(b.subarray(i + 12, i + 12 + csize), size));
      i += 12 + csize;
    } else if (m === "bv4-") {
      const size = v.getUint32(4, true);
      parts.push(b.subarray(i + 8, i + 8 + size));
      i += 8 + size;
    } else {
      fail(`compressed block "${m}"`);
    }
  }
  return fail("compressed stream has no end");
}

// ------------------------------------------------------------------ tpl

type Node = "v" | "u" | "f" | { kind: "A" | "S"; children: Node[] };
/** A tpl value: a number, a struct (array of values) or an array. */
export type TplValue = number | TplValue[];

function parseFormat(fmt: string, i = 0): [Node[], number] {
  const nodes: Node[] = [];
  while (i < fmt.length) {
    const c = fmt[i];
    if (c === "A" || c === "S") {
      if (fmt[i + 1] !== "(") fail("tpl format");
      const [children, next] = parseFormat(fmt, i + 2);
      nodes.push({ kind: c, children });
      i = next;
    } else if (c === ")") {
      return [nodes, i + 1];
    } else if (c === "v" || c === "u" || c === "f") {
      nodes.push(c);
      i++;
    } else {
      fail(`tpl format character "${c}"`);
    }
  }
  return [nodes, i];
}

/**
 * A tpl image: "tpl", a flags byte, the total length (u32), a NUL-ended
 * format string, then the values in format order (little-endian).
 */
export function tpl(b: Uint8Array): { fmt: string; values: TplValue[] } {
  if (b[0] !== 0x74 || b[1] !== 0x70 || b[2] !== 0x6c) fail("not a tpl image");
  const v = view(b);
  if (v.getUint32(4, true) !== b.length) fail("tpl length");
  const end = b.indexOf(0, 8);
  if (end < 0) fail("tpl format");
  const fmt = new TextDecoder().decode(b.subarray(8, end));
  let i = end + 1;

  const read = (nodes: Node[]): TplValue[] => {
    const out: TplValue[] = [];
    for (const n of nodes) {
      if (i > b.length) fail("tpl data");
      if (n === "v") {
        out.push(v.getUint16(i, true));
        i += 2;
      } else if (n === "u") {
        out.push(v.getUint32(i, true));
        i += 4;
      } else if (n === "f") {
        out.push(v.getFloat32(i, true));
        i += 4;
      } else if (n.kind === "S") {
        out.push(read(n.children));
      } else {
        const count = v.getUint32(i, true);
        i += 4;
        if (count > b.length) fail("tpl array");
        const arr: TplValue[] = [];
        for (let k = 0; k < count; k++) {
          const item = read(n.children);
          arr.push(item.length === 1 ? item[0] : item);
        }
        out.push(arr);
      }
    }
    return out;
  };

  const values = read(parseFormat(fmt)[0]);
  if (i !== b.length) fail("tpl length");
  return { fmt, values };
}

const scratch = new DataView(new ArrayBuffer(4));

/** A u32 slot holding a float32's bits (how tpl stores geometry). */
export function uf(x: TplValue | undefined): number {
  if (typeof x !== "number") return 0;
  scratch.setUint32(0, x, true);
  return scratch.getFloat32(0, true);
}
