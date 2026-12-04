/*
 * The plain text of an RTF document, with its first font size and text
 * colour. Older GoodNotes text boxes (element kind 8) store their text as
 * RTF written by Apple's text system; formatting runs are dropped.
 */

export interface RtfText {
  text: string;
  /** In points (`\fs` counts half points). */
  fontSize?: number;
  /** 0..255 each */
  color?: [number, number, number];
}

/** Groups whose content is not text. */
const DESTINATIONS = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "listtable", "listoverridetable", "themedata", "latentstyles"]);

const cp1252 = new TextDecoder("windows-1252");

export function parseRtf(src: string): RtfText {
  let text = "";
  let fontSize: number | undefined;
  let colorIndex: number | undefined;
  const colors: [number, number, number][] = [];
  let rgb: [number, number, number] = [0, 0, 0];

  interface State {
    skip: boolean;
    colors: boolean;
    /** Characters to skip after `\u` (`\uc`). */
    uc: number;
  }
  let state: State = { skip: false, colors: false, uc: 1 };
  const stack: State[] = [];
  let pendingSkip = 0;

  const emit = (s: string) => {
    if (state.skip) return;
    if (pendingSkip > 0) {
      pendingSkip--;
      return;
    }
    text += s;
  };

  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "{") {
      stack.push(state);
      state = { ...state };
      i++;
      continue;
    }
    if (c === "}") {
      state = stack.pop() ?? state;
      i++;
      continue;
    }
    if (c === "\r" || c === "\n") {
      i++;
      continue;
    }
    if (state.colors && c === ";") {
      colors.push(rgb);
      rgb = [0, 0, 0];
      i++;
      continue;
    }
    if (c !== "\\") {
      emit(c);
      i++;
      continue;
    }

    // A control symbol or word.
    const n = src[i + 1];
    if (n === undefined) break;
    if (n === "\\" || n === "{" || n === "}") {
      emit(n);
      i += 2;
      continue;
    }
    if (n === "'") {
      emit(cp1252.decode(new Uint8Array([parseInt(src.slice(i + 2, i + 4), 16) || 0x3f])));
      i += 4;
      continue;
    }
    if (n === "*") {
      state.skip = true;
      i += 2;
      continue;
    }
    if (n === "\n" || n === "\r") {
      emit("\n");
      i += 2;
      continue;
    }
    if (n === "~") {
      emit(" ");
      i += 2;
      continue;
    }
    if (!/[a-z]/i.test(n)) {
      i += 2; // \- \_ \| and the like
      continue;
    }

    const m = /^([a-z]+)(-?\d+)? ?/i.exec(src.slice(i + 1, i + 40))!;
    i += 1 + m[0].length;
    const word = m[1];
    const arg = m[2] === undefined ? undefined : Number(m[2]);

    if (DESTINATIONS.has(word)) {
      if (word === "colortbl") state.colors = true;
      else state.skip = true;
      continue;
    }
    switch (word) {
      case "par":
      case "line":
        emit("\n");
        break;
      case "tab":
        emit("\t");
        break;
      case "u":
        if (arg !== undefined) {
          emit(String.fromCharCode(arg < 0 ? arg + 65536 : arg));
          pendingSkip = state.skip ? 0 : state.uc;
        }
        break;
      case "uc":
        state.uc = arg ?? 1;
        break;
      case "red":
        rgb = [arg ?? 0, rgb[1], rgb[2]];
        break;
      case "green":
        rgb = [rgb[0], arg ?? 0, rgb[2]];
        break;
      case "blue":
        rgb = [rgb[0], rgb[1], arg ?? 0];
        break;
      case "fs":
        if (!state.skip && fontSize === undefined && arg) fontSize = arg / 2;
        break;
      case "cf":
        if (!state.skip && colorIndex === undefined && arg !== undefined) colorIndex = arg;
        break;
    }
  }

  return {
    text: text.replace(/\n+$/, ""),
    fontSize,
    color: colorIndex ? colors[colorIndex] : undefined,
  };
}
