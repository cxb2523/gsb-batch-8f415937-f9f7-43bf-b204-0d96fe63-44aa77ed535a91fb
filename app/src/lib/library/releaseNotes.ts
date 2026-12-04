export type InlinePart =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "code"; text: string };

export type NoteBlock =
  | { kind: "heading"; text: string }
  | { kind: "list"; items: InlinePart[][] }
  | { kind: "paragraph"; parts: InlinePart[] };

/**
 * Parses GitHub release-note Markdown (headings, bullet lists, paragraphs,
 * `**bold**` and `` `code` ``) into safe structured blocks without HTML
 * injection.
 */
export function parseReleaseNotes(markdown: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let list: InlinePart[][] | null = null;

  const flushList = () => {
    if (list && list.length > 0) blocks.push({ kind: "list", items: list });
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushList();
      continue;
    }

    const heading = /^#{1,4}\s+(.+)$/.exec(line);
    if (heading) {
      flushList();
      blocks.push({ kind: "heading", text: heading[1].trim() });
      continue;
    }

    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    if (bullet) {
      if (!list) list = [];
      list.push(parseInline(bullet[1].trim()));
      continue;
    }

    flushList();
    blocks.push({ kind: "paragraph", parts: parseInline(line) });
  }

  flushList();
  return blocks;
}

export function parseInline(text: string): InlinePart[] {
  // Collapse markdown links `[label](url)` to `label` so release notes read cleanly.
  const cleaned = text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1");
  const parts: InlinePart[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    if (m.index > last) parts.push({ kind: "text", text: cleaned.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith("**")) parts.push({ kind: "bold", text: tok.slice(2, -2) });
    else parts.push({ kind: "code", text: tok.slice(1, -1) });
    last = m.index + tok.length;
  }
  if (last < cleaned.length) parts.push({ kind: "text", text: cleaned.slice(last) });
  return parts;
}
