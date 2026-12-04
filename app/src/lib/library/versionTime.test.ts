import { describe, expect, it } from "vitest";
import { versionTime } from "./versionTime";

describe("versionTime", () => {
  const now = new Date(2026, 11, 1, 15, 0);
  const at = (d: number, h: number, m = 0, y = 2026, mo = 11) => new Date(y, mo, d, h, m).getTime();

  it("says today and yesterday", () => {
    expect(versionTime(at(1, 14, 30), now)).toMatch(/^Today, /);
    expect(versionTime(at(30, 23, 50, 2026, 10), now)).toMatch(/^Yesterday, /);
  });

  it("gives the date further back, with the year only when it differs", () => {
    const older = versionTime(at(20, 9), now);
    expect(older).not.toMatch(/Today|Yesterday|2026/);
    expect(versionTime(at(20, 9, 0, 2025), now)).toMatch(/2025/);
  });
});
