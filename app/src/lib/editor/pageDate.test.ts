import { describe, expect, it } from "vitest";
import { firstWeekday, isSameDay, monthGrid, pageDateLabel, weekdayNames, withDay, withTime } from "./pageDate";

describe("pageDate", () => {
  it("labels a page only when it has a date", () => {
    expect(pageDateLabel({ created_at: null })).toBeUndefined();
    expect(pageDateLabel({ created_at: new Date(2026, 10, 30, 14, 30).getTime() })).toBeTruthy();
  });

  it("knows the first day of the week per locale", () => {
    expect(firstWeekday("de-DE")).toBe(1);
    expect(firstWeekday("en-US")).toBe(0);
    expect(firstWeekday("not a locale!")).toBe(1);
  });

  it("names the weekdays from the week start", () => {
    expect(weekdayNames(1, "en-GB")).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(weekdayNames(0, "en-US")[0]).toBe("Sun");
  });

  it("lays out a month as six full weeks", () => {
    // November 2026 starts on a Sunday.
    const monday = monthGrid(2026, 10, 1);
    expect(monday).toHaveLength(42);
    expect(monday[0]).toEqual({ year: 2026, month: 9, day: 26, inMonth: false });
    expect(monday[6]).toEqual({ year: 2026, month: 10, day: 1, inMonth: true });
    expect(monday.filter((d) => d.inMonth)).toHaveLength(30);

    const sunday = monthGrid(2026, 10, 0);
    expect(sunday[0]).toEqual({ year: 2026, month: 10, day: 1, inMonth: true });

    // Year boundaries roll over.
    const dec = monthGrid(2026, 11, 1);
    expect(dec.at(-1)).toMatchObject({ year: 2027, month: 0, inMonth: false });
  });

  it("changes the day but keeps the time, and the other way round", () => {
    const ms = new Date(2026, 10, 30, 9, 5).getTime();
    expect(withDay(ms, 2026, 1, 14)).toBe(new Date(2026, 1, 14, 9, 5).getTime());
    expect(withTime(ms, 17, 45)).toBe(new Date(2026, 10, 30, 17, 45).getTime());
    // Clamped, not rolled into the next day.
    expect(withTime(ms, 25, 99)).toBe(new Date(2026, 10, 30, 23, 59).getTime());
    expect(withTime(ms, -3, 7.8)).toBe(new Date(2026, 10, 30, 0, 7).getTime());
  });

  it("dates an undated page at the current time of day", () => {
    const d = new Date(withDay(null, 2026, 0, 2));
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 0, 2]);
  });

  it("matches days in local time", () => {
    const ms = new Date(2026, 10, 30, 23, 59).getTime();
    expect(isSameDay(ms, { year: 2026, month: 10, day: 30 })).toBe(true);
    expect(isSameDay(ms, { year: 2026, month: 11, day: 1 })).toBe(false);
    expect(isSameDay(null, { year: 2026, month: 10, day: 30 })).toBe(false);
  });
});
