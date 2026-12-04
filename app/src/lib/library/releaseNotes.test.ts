import { describe, expect, test } from "vitest";
import { parseReleaseNotes } from "./releaseNotes.ts";

describe("parseReleaseNotes", () => {
  test("parses headings, bullets, inline bold/code, and markdown links", () => {
    const md = [
      "## What's Changed",
      "",
      "- **Notification center**: review `popupManager` alerts ([PR #42](https://github.com/a/b/pull/42))",
      "* Fix linked-window save bug",
      "",
      "Thanks for testing!",
    ].join("\n");

    expect(parseReleaseNotes(md)).toEqual([
      { kind: "heading", text: "What's Changed" },
      {
        kind: "list",
        items: [
          [
            { kind: "bold", text: "Notification center" },
            { kind: "text", text: ": review " },
            { kind: "code", text: "popupManager" },
            { kind: "text", text: " alerts (PR #42)" },
          ],
          [{ kind: "text", text: "Fix linked-window save bug" }],
        ],
      },
      { kind: "paragraph", parts: [{ kind: "text", text: "Thanks for testing!" }] },
    ]);
  });
});
