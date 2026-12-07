export const ACCOUNT_COLORS = ["blue", "green", "amber", "violet"];

// Sizes scale the whole popup. Chrome caps extension popups at 600px tall, so the layout height shrinks as zoom grows.
export const SIZES = [
  { id: "small", label: "Small", zoom: 1 },
  { id: "medium", label: "Medium", zoom: 1.1 },
  { id: "large", label: "Large", zoom: 1.2 },
  { id: "xlarge", label: "Extra large", zoom: 1.35 },
];
const BASE_HEIGHT = 580;
const MAX_POPUP_HEIGHT = 596;

export function sizeStyle(sizeId, fitContent = false) {
  const { zoom } = SIZES.find((s) => s.id === sizeId) ?? SIZES[1];
  return fitContent ? { zoom } : { zoom, height: Math.min(BASE_HEIGHT, Math.floor(MAX_POPUP_HEIGHT / zoom)) };
}

export function stepSize(sizeId, delta) {
  const index = SIZES.findIndex((s) => s.id === sizeId);
  return SIZES[Math.min(SIZES.length - 1, Math.max(0, (index === -1 ? 1 : index) + delta))].id;
}

export const DEFAULT_SETTINGS = {
  size: "medium",
  theme: "system",
  badge: "all",
  notify: "people",
  markOnOpen: false,
  seenHint: false,
};

const LATER_HOUR = 18;
const MORNING_HOUR = 8;

function at(date, days, hour) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  next.setHours(hour, 0, 0, 0);
  return next;
}

/**
 * Snooze choices with real wake-up times for "now". Late in the day, "Later today" becomes "In 3 hours".
 * @param {Date} now
 * @returns {{ id: string, label: string, until: number }[]}
 */
export function snoozeOptions(now = new Date()) {
  const day = now.getDay();
  const isWeekend = day === 0 || day === 6;
  const toSaturday = ((6 - day + 7) % 7) || 7;
  const toMonday = ((1 - day + 7) % 7) || 7;
  const later = now.getHours() < LATER_HOUR - 1
    ? { id: "later", label: "Later today", until: at(now, 0, LATER_HOUR).getTime() }
    : { id: "later", label: "In 3 hours", until: now.getTime() + 3 * 3_600_000 };
  return [
    later,
    { id: "tomorrow", label: "Tomorrow", until: at(now, 1, MORNING_HOUR).getTime() },
    { id: "weekend", label: isWeekend ? "Next weekend" : "This weekend", until: at(now, toSaturday, 9).getTime() },
    { id: "next-week", label: "Next week", until: at(now, toMonday, MORNING_HOUR).getTime() },
  ];
}

export function snoozeUntil(optionId, now = new Date()) {
  return snoozeOptions(now).find((o) => o.id === optionId)?.until ?? now.getTime() + 3 * 3_600_000;
}

export function initials(name) {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts.at(-1)[0] : "")).toUpperCase();
}

export function gmailUrl(account, message) {
  const user = account?.email ? "?authuser=" + encodeURIComponent(account.email) : "";
  const hash = message?.threadId ? "#inbox/" + message.threadId : "#inbox";
  return "https://mail.google.com/mail/u/" + user + hash;
}
