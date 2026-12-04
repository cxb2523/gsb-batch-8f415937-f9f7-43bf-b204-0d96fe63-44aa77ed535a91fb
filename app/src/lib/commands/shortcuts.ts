export interface ParsedShortcut {
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

/**
 * Parses a shortcut string such as `"Ctrl+Shift+T"`, `"Ctrl+,"`, `"F5"`,
 * `"PageDown"` or `"p"` into a normalized descriptor.
 */
export function parseShortcut(spec: string): ParsedShortcut {
  let ctrl = false;
  let shift = false;
  let alt = false;
  let meta = false;
  let key = "";

  for (const part of spec.split("+")) {
    const lower = part.trim().toLowerCase();
    if (lower === "ctrl" || lower === "control") ctrl = true;
    else if (lower === "shift") shift = true;
    else if (lower === "alt") alt = true;
    else if (lower === "meta" || lower === "cmd" || lower === "super") meta = true;
    else key = lower;
  }

  return { key, ctrl, shift, alt, meta };
}

export type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

export function matchesShortcut(e: KeyLike, shortcut: ParsedShortcut): boolean {
  if (e.ctrlKey !== shortcut.ctrl) return false;
  if (e.shiftKey !== shortcut.shift) return false;
  if (e.altKey !== shortcut.alt) return false;
  if (e.metaKey !== shortcut.meta) return false;
  return e.key.toLowerCase() === shortcut.key;
}

export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest("input, textarea, select") !== null)
  );
}
