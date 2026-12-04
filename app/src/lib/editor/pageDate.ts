import type { Page } from "#lib/tauri/bindings.ts";

/*
 * The date and time a page was added (`Page.created_at`), shown in its top
 * margin with the `page_dates` setting: the same place on screen, in
 * exports, thumbnails and the presenter view.
 */

const format = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** e.g. "Thu, 27 Nov 2026, 14:43" (in the system's language); undefined without a date. */
export function pageDateLabel(page: Pick<Page, "created_at">): string | undefined {
  return page.created_at ? format.format(new Date(page.created_at)) : undefined;
}

/** Where the label sits, in content units: right-aligned in the top margin. */
export const PAGE_DATE = { right: 32, top: 30, size: 12, color: "#8c8c99" } as const;

/*
 * Calendar helpers for the date picker in Page setup (`DatePicker.svelte`).
 * All in local time: a page dated "Monday 09:00" stays that, whatever the
 * timezone offset of the day.
 */

/** One cell of the month grid; `month` is 0-based, like `Date`. */
export interface CalendarDay {
  year: number;
  month: number;
  day: number;
  /** False for the days of the previous/next month that fill the grid. */
  inMonth: boolean;
}

type WeekInfoLocale = Intl.Locale & {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
};

/** First day of the week for `locale` (0 = Sunday … 6 = Saturday); Monday if unknown. */
export function firstWeekday(locale?: string): number {
  try {
    const loc = new Intl.Locale(locale ?? navigator.language) as WeekInfoLocale;
    // `getWeekInfo()` is the current API, `weekInfo` the older getter (WebKit).
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    // Intl numbers the days 1 = Monday … 7 = Sunday.
    if (info) return info.firstDay % 7;
  } catch {
    // No `navigator` or an unknown locale: fall through.
  }
  return 1;
}

/** Short weekday names (e.g. "Mo"…"Su"), starting on `weekStart`. */
export function weekdayNames(weekStart: number, locale?: string): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: "short" });
  // 1 Jan 2023 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2023, 0, 1 + ((weekStart + i) % 7))));
}

/** The 6 × 7 days shown for `month` (0-based), starting on `weekStart`. */
export function monthGrid(year: number, month: number, weekStart: number): CalendarDay[] {
  const lead = (new Date(year, month, 1).getDay() - weekStart + 7) % 7;
  return Array.from({ length: 42 }, (_, i) => {
    // `Date` rolls day 0, -1, 32, … over into the neighbouring months.
    const d = new Date(year, month, 1 - lead + i);
    return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), inMonth: d.getMonth() === month };
  });
}

/** `ms` moved to another day, keeping its time of day (the current time when there is no date yet). */
export function withDay(ms: number | null | undefined, year: number, month: number, day: number): number {
  const base = ms != null ? new Date(ms) : new Date();
  return new Date(year, month, day, base.getHours(), base.getMinutes()).getTime();
}

/** `ms` at another time of day; out-of-range values are clamped, not rolled over. */
export function withTime(ms: number, hours: number, minutes: number): number {
  const d = new Date(ms);
  const h = Math.min(23, Math.max(0, Math.trunc(hours)));
  const m = Math.min(59, Math.max(0, Math.trunc(minutes)));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
}

/** Whether `ms` falls on the given day (local time). */
export function isSameDay(ms: number | null | undefined, day: Pick<CalendarDay, "year" | "month" | "day">): boolean {
  if (ms == null) return false;
  const d = new Date(ms);
  return d.getFullYear() === day.year && d.getMonth() === day.month && d.getDate() === day.day;
}
