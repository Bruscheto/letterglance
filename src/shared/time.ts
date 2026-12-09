import type { I18n } from "../i18n/index.ts";

const MINUTE = 60_000;
const DAY = 86_400_000;
const WEEK_DAYS = 6;

const format = (i18n: I18n, ms: number, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(i18n.locale, options).format(ms);
const timeOfDay = (i18n: I18n, ms: number): string => format(i18n, ms, { hour: "numeric", minute: "2-digit" });

function startOfDay(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function shortTime(i18n: I18n, ms: number, now = Date.now()): string {
  const today = startOfDay(now);
  // Rows sit under a Today / Yesterday heading, so those only need the time of day.
  if (ms >= today - DAY) return timeOfDay(i18n, ms);
  if (ms >= today - WEEK_DAYS * DAY) return format(i18n, ms, { weekday: "short" });
  return format(i18n, ms, { month: "short", day: "numeric" });
}

/** Past this many days a weekday would be ambiguous, so the date is shown instead. */
const WEEKDAY_RANGE_DAYS = 8;

/** "6:00 PM" for today, "Sat 9:00 AM" within the week ahead, otherwise "Dec 24, 9:00 AM". */
export function snoozeTime(i18n: I18n, ms: number, now = Date.now()): string {
  if (ms < startOfDay(now) + DAY) return timeOfDay(i18n, ms);
  if (ms < startOfDay(now) + WEEKDAY_RANGE_DAYS * DAY) return format(i18n, ms, { weekday: "short", hour: "numeric", minute: "2-digit" });
  return format(i18n, ms, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "Thu, Dec 24 at 9:00 AM": one Intl call would write "Thu, Dec 24, 9:00 AM", so the sentence is the dictionary's. */
export function fullTime(i18n: I18n, ms: number): string {
  const date = format(i18n, ms, { weekday: "short", month: "short", day: "numeric" });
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
  const today = startOfDay(now);
  if (ms >= today) return "today";
  if (ms >= today - DAY) return "yesterday";
  return "earlier";
}

export function groupLabel(i18n: I18n, group: Group): string {
  return i18n.t(`time.${group}`);
}

/** "6 PM", "18时": an hour of the day for quiet hours. */
export function hourLabel(i18n: I18n, hour: number): string {
  return format(i18n, new Date(2000, 0, 1, hour).getTime(), { hour: "numeric" });
}
