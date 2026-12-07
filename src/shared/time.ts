const LOCALE = "en-US";
const MINUTE = 60_000;
const DAY = 86_400_000;
const WEEK_DAYS = 6;

const timeOfDay = (ms: number): string => new Date(ms).toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });

function startOfDay(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function shortTime(ms: number, now = Date.now()): string {
  const today = startOfDay(now);
  // Rows sit under a Today / Yesterday heading, so those only need the time of day.
  if (ms >= today - DAY) return timeOfDay(ms);
  if (ms >= today - WEEK_DAYS * DAY) return new Date(ms).toLocaleDateString(LOCALE, { weekday: "short" });
  return new Date(ms).toLocaleDateString(LOCALE, { month: "short", day: "numeric" });
}

/** "6:00 PM" for today, otherwise "Sat 9:00 AM". */
export function snoozeTime(ms: number, now = Date.now()): string {
  if (ms < startOfDay(now) + DAY) return timeOfDay(ms);
  return `${new Date(ms).toLocaleDateString(LOCALE, { weekday: "short" })} ${timeOfDay(ms)}`;
}

export function fullTime(ms: number): string {
  const day = new Date(ms).toLocaleDateString(LOCALE, { weekday: "short", month: "short", day: "numeric" });
  return `${day} at ${timeOfDay(ms)}`;
}

export function relativeTime(ms: number, now = Date.now()): string {
  const minutes = Math.round((now - ms) / MINUTE);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return shortTime(ms, now);
}

export type GroupLabel = "Today" | "Yesterday" | "Earlier";

export function groupLabel(ms: number, now = Date.now()): GroupLabel {
  const today = startOfDay(now);
  if (ms >= today) return "Today";
  if (ms >= today - DAY) return "Yesterday";
  return "Earlier";
}
