/** Offset of `tz` from UTC, in ms, at the given instant. */
function offsetAt(ts: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  }).formatToParts(ts);
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - ts;
}

/** Epoch ms for a wall-clock `YYYY-MM-DD` and `HH:MM` in `tz`. */
export function zonedToUtc(date: string, time: string, tz: string): number {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const guess = wall - offsetAt(wall, tz);
  return wall - offsetAt(guess, tz);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function isDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;
}
export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function isTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz !== "";
  } catch {
    return false;
  }
}

/** Format a calendar date (no timezone involved). */
export function fmtDate(date: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(Date.parse(`${date}T00:00:00Z`));
}

/** "19:00" -> "7:00 PM" */
export function fmtTime(time: string): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "7:00 – 10:30 PM", or "11:00 AM – 1:00 PM" when the halves differ. Just the start if there's no end. */
export function fmtRange(start: string, end: string): string {
  const a = fmtTime(start);
  if (!end) return a;
  const b = fmtTime(end);
  return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} – ${b}`;
}

export function tzAbbrev(ts: number, tz: string): string {
  const name = (locale: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: "short" })
      .formatToParts(ts).find((p) => p.type === "timeZoneName")!.value;
  const us = name("en-US");
  // en-US prints "GMT+1" for Europe, where en-GB knows "CET".
  return us.startsWith("GMT") ? name("en-GB") : us;
}

export function timeAgo(ts: number, now: number, tz: string): string {
  const mins = Math.floor((now - ts) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const day = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(t);
  if (day(ts) === day(now)) return `${Math.floor(mins / 60)}h ago`;
  if (day(ts) === addDays(day(now), -1)) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(ts);
}
