import { useEffect, useState } from "react";

const LOCALE = "en-US";
const MINUTE = 60_000;
const DAY = 86_400_000;

function startOfDay(ms) {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function shortTime(ms, now = Date.now()) {
  const today = startOfDay(now);
  // Rows sit under a Today / Yesterday heading, so those only need the time of day.
  if (ms >= today - DAY) return new Date(ms).toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });
  if (ms >= today - 6 * DAY) return new Date(ms).toLocaleDateString(LOCALE, { weekday: "short" });
  return new Date(ms).toLocaleDateString(LOCALE, { month: "short", day: "numeric" });
}

/** "6:00 PM" for today, otherwise "Sat 9:00 AM". */
export function snoozeTime(ms, now = Date.now()) {
  const time = new Date(ms).toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });
  if (ms < startOfDay(now) + DAY) return time;
  return `${new Date(ms).toLocaleDateString(LOCALE, { weekday: "short" })} ${time}`;
}

export function fullTime(ms) {
  const date = new Date(ms);
  const day = date.toLocaleDateString(LOCALE, { weekday: "short", month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });
  return `${day} at ${time}`;
}

export function relativeTime(ms, now = Date.now()) {
  const minutes = Math.round((now - ms) / MINUTE);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return shortTime(ms, now);
}

export function groupLabel(ms, now = Date.now()) {
  const today = startOfDay(now);
  if (ms >= today) return "Today";
  if (ms >= today - DAY) return "Yesterday";
  return "Earlier";
}

export function useNow(interval = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
