import { describe, expect, it } from "bun:test";
import { bv41, delimited, f32, lz4Block, num, pb, str, sub, tpl, uf } from "./binary.ts";
import { contentId } from "./goodnotes.ts";
import { centreLine } from "./convert.ts";

const bytes = (...v: number[]) => new Uint8Array(v);
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const floatBits = (f: number) => {
  const v = new DataView(new ArrayBuffer(4));
  v.setFloat32(0, f, true);
  return v.getUint32(0, true);
};

describe("protobuf", () => {
  it("reads varints, strings, floats and nested messages", () => {
    // 1: 300 (varint), 2: "hi", 3: {1: 1.5f}
    const inner = [0x0d, ...le32(floatBits(1.5))];
    const m = pb(bytes(0x08, 0xac, 0x02, 0x12, 2, ...ascii("hi"), 0x1a, inner.length, ...inner));
    expect(num(m, 1)).toBe(300);
    expect(str(m, 2)).toBe("hi");
    expect(f32(sub(m, 3), 1)).toBe(1.5);
    expect(num(m, 9, 7)).toBe(7);
  });

  it("splits a delimited stream", () => {
    expect(delimited(bytes(2, 8, 1, 1, 8)).map((r) => [...r])).toEqual([[8, 1], [8]]);
  });

  it("refuses a field that runs past the end", () => {
    expect(() => pb(bytes(0x12, 5, 1))).toThrow(/damaged/);
  });
});

describe("LZ4", () => {
  it("decodes literals and an overlapping match", () => {
    // "ab" then a match of 6 at offset 2 -> "abababab"
    expect(new TextDecoder().decode(lz4Block(bytes(0x22, ...ascii("ab"), 2, 0), 8))).toBe("abababab");
  });

  it("refuses a match before the start", () => {
    expect(() => lz4Block(bytes(0x10, 0x61, 5, 0), 5)).toThrow(/LZ4/);
  });

  it("joins bv41 and stored blocks", () => {
    const block = [0x22, ...ascii("ab"), 2, 0];
    const stream = [...ascii("bv41"), ...le32(8), ...le32(block.length), ...block, ...ascii("bv4-"), ...le32(1), 0x21, ...ascii("bv4$")];
    expect(new TextDecoder().decode(bv41(bytes(...stream)))).toBe("abababab!");
  });
});

describe("tpl", () => {
  it("reads structs and arrays in format order", () => {
    const fmt = ascii("vA(S(uu))");
    const data = [7, 0, ...le32(1), ...le32(floatBits(2)), ...le32(floatBits(3))];
    const total = 8 + fmt.length + 1 + data.length;
    const { values } = tpl(bytes(...ascii("tpl"), 0, ...le32(total), ...fmt, 0, ...data));
    expect(values[0]).toBe(7);
    expect((values[1] as number[][])[0].map(uf)).toEqual([2, 3]);
  });
});

describe("notebook", () => {
  it("names a page's content file by its id plus one", () => {
    expect(contentId("A5B76E6E-F47B-4123-94DE-E27798090B10")).toBe("A5B76E6E-F47B-4123-94DE-E27798090B11");
    expect(contentId("00000000-0000-0000-0000-0000000000FF")).toBe("00000000-0000-0000-0000-000000000100");
  });

  it("samples a curve through its end points", () => {
    const line = centreLine({ x: 0, y: 0, w: 1 }, [[{ x: 5, y: 0, w: 1 }, { x: 10, y: 0, w: 3 }]]);
    expect(line[0]).toEqual({ x: 0, y: 0, w: 1 });
    expect(line.at(-1)).toEqual({ x: 10, y: 0, w: 3 });
  });
});
