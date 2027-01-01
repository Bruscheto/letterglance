import type { I18n } from "../i18n/index.ts";

const MINUTE = 60_000;
const WEEK_DAYS = 6;

// Every row uses the same few formats. Reuse them until the interface language changes.
function formatter(options: Intl.DateTimeFormatOptions) {
  const formats = new WeakMap<I18n, Intl.DateTimeFormat>();
  return (i18n: I18n, ms: number): string => {
    let format = formats.get(i18n);
    if (!format) {
      format = new Intl.DateTimeFormat(i18n.locale, options);
      formats.set(i18n, format);
    }
    return format.format(ms);
  };
}

const timeOfDay = formatter({ hour: "numeric", minute: "2-digit" });
const weekday = formatter({ weekday: "short" });
const monthDay = formatter({ month: "short", day: "numeric" });
const weekdayTime = formatter({ weekday: "short", hour: "numeric", minute: "2-digit" });
const monthDayTime = formatter({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const fullDate = formatter({ weekday: "short", month: "short", day: "numeric" });
const hourOfDay = formatter({ hour: "numeric" });

// Move by local calendar days. A daylight saving transition can make a day 23 or 25 hours.
function startOfDay(ms: number, offset = 0): number {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

export function shortTime(i18n: I18n, ms: number, now = Date.now()): string {
  // Rows sit under a Today / Yesterday heading, so those only need the time of day.
  if (ms >= startOfDay(now, -1)) return timeOfDay(i18n, ms);
  if (ms >= startOfDay(now, -WEEK_DAYS)) return weekday(i18n, ms);
  return monthDay(i18n, ms);
}

/** Past this many days a weekday would be ambiguous, so the date is shown instead. */
const WEEKDAY_RANGE_DAYS = 8;

/** "6:00 PM" for today, "Sat 9:00 AM" within the week ahead, otherwise "Dec 24, 9:00 AM". */
export function snoozeTime(i18n: I18n, ms: number, now = Date.now()): string {
  if (ms < startOfDay(now, 1)) return timeOfDay(i18n, ms);
  if (ms < startOfDay(now, WEEKDAY_RANGE_DAYS)) return weekdayTime(i18n, ms);
  return monthDayTime(i18n, ms);
}

/** "Thu, Dec 24 at 9:00 AM": one Intl call would write "Thu, Dec 24, 9:00 AM", so the sentence is the dictionary's. */
export function fullTime(i18n: I18n, ms: number): string {
  const date = fullDate(i18n, ms);
  return i18n.t("time.dateAtTime", { date, time: timeOfDay(i18n, ms) });
}

export function relativeTime(i18n: I18n, ms: number, now = Date.now()): string {
  const minutes = Math.round((now - ms) / MINUTE);
  if (minutes < 1) return i18n.t("time.justNow");
  if (minutes < 60) return i18n.t("time.minutesAgo", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return i18n.t("time.hoursAgo", { count: hours });
  return shortTime(i18n, ms, now);
}

export type Group = "today" | "yesterday" | "earlier";

export function groupOf(ms: number, now = Date.now()): Group {
  if (ms >= startOfDay(now)) return "today";
  if (ms >= startOfDay(now, -1)) return "yesterday";
  return "earlier";
}

export function groupLabel(i18n: I18n, group: Group): string {
  return i18n.t(`time.${group}`);
}

/** "6 PM", "18时": an hour of the day for quiet hours. */
export function hourLabel(i18n: I18n, hour: number): string {
  return hourOfDay(i18n, new Date(2000, 0, 1, hour).getTime());
}
