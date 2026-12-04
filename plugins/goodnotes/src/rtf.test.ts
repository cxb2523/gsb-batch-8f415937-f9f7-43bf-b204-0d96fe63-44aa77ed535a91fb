import { describe, expect, it } from "bun:test";
import { parseRtf } from "./rtf.ts";

// As GoodNotes writes it (Apple's text system).
const BOX = String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2822
\cocoatextscaling1\cocoaplatform1{\fonttbl\f0\fnil\fcharset0 HelveticaNeue;}
{\colortbl;\red255\green255\blue255;\red200\green10\blue0;}
{\*\expandedcolortbl;;\cssrgb\c0\c0\c0;}
\pard\tx560\tx1120\sl-512\partightenfactor0

\f0\fs44 \cf2 Plicht 2}`;

describe("parseRtf", () => {
  it("reads the text, its size and colour, and skips the tables", () => {
    expect(parseRtf(BOX)).toEqual({ text: "Plicht 2", fontSize: 22, color: [200, 10, 0] });
  });

  it("turns paragraphs into lines and decodes escapes", () => {
    const r = parseRtf(String.raw`{\rtf1 Ern\'e4hrung\par zweite 荤?Zeile\line \{x\}\par}`);
    expect(r.text).toBe("Ernährung\nzweite €Zeile\n{x}");
  });

  it("keeps a backslash-newline as a line break", () => {
    expect(parseRtf("{\\rtf1 a\\\nb}").text).toBe("a\nb");
  });
});
