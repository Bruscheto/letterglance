import type {
  Account, AccountColor, InterfaceLanguage, Message, NotifyMode, SendDelay, Settings, SizeId, SnoozeOption, SnoozeOptionId, SummaryDetail,
  SummaryLanguage,
} from "./types.ts";
import { PSEUDO_AVAILABLE } from "../i18n/index.ts";
import type { I18n } from "../i18n/index.ts";

export const ACCOUNT_COLORS: readonly AccountColor[] = ["blue", "green", "amber", "violet"];

export const DEFAULT_SETTINGS: Settings = {
  size: "medium",
  theme: "system",
  badge: "needs",
  notify: "needs",
  mailSound: "oxygen",
  markOnOpen: false,
  checkSpam: true,
  seenHint: false,
  seenAnyApp: false,
  quietHours: false,
  quietFrom: 22,
  quietTo: 7,
  showPictures: false,
  sendDelay: 5,
  summaryLanguage: "email",
  summaryDetail: "brief",
  assistInstructions: "",
  interfaceLanguage: "browser",
};

export const SEND_DELAYS: readonly SendDelay[] = [0, 5, 10, 20, 30];

/** Shown in the interface language: "summaryLanguage.<id>" in the dictionary. */
export const SUMMARY_LANGUAGES: readonly SummaryLanguage[] = ["email", "en", "zh-Hans", "zh-Hant", "es", "fr", "de", "ja", "ko"];

/** Interface languages offered in Settings, each written in its own language so the way back is always readable. */
export const INTERFACE_LANGUAGES: readonly { id: Exclude<InterfaceLanguage, "browser">; name: string }[] = [
  { id: "en", name: "English" },
  { id: "zh-Hans", name: "简体中文" },
  ...(PSEUDO_AVAILABLE ? [{ id: "pseudo" as const, name: "Pseudo" }] : []),
];
const INTERFACE_LANGUAGE_IDS: readonly InterfaceLanguage[] = ["browser", ...INTERFACE_LANGUAGES.map((l) => l.id)];
const SUMMARY_DETAILS: readonly SummaryDetail[] = ["brief", "detailed"];
const NOTIFY_MODES: readonly NotifyMode[] = ["needs", "all", "people", "off"];

export const MAX_INSTRUCTIONS_CHARS = 500;

/** Trimmed, without control characters other than line breaks, and at most MAX_INSTRUCTIONS_CHARS long. */
export function cleanInstructions(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim().slice(0, MAX_INSTRUCTIONS_CHARS);
}

const oneOf = <T,>(allowed: readonly T[], value: unknown, fallback: T): T => (allowed.includes(value as T) ? value as T : fallback);

/** Stored settings over the defaults; values this version does not know fall back to their default. */
export function withSettingsDefaults(value: unknown): Settings {
  const stored = typeof value === "object" && value !== null ? value as Partial<Settings> : {};
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  return {
    ...merged,
    notify: oneOf(NOTIFY_MODES, merged.notify, DEFAULT_SETTINGS.notify),
    sendDelay: oneOf(SEND_DELAYS, merged.sendDelay, DEFAULT_SETTINGS.sendDelay),
    summaryLanguage: oneOf(SUMMARY_LANGUAGES, merged.summaryLanguage, DEFAULT_SETTINGS.summaryLanguage),
    interfaceLanguage: oneOf(INTERFACE_LANGUAGE_IDS, merged.interfaceLanguage, DEFAULT_SETTINGS.interfaceLanguage),
    summaryDetail: oneOf(SUMMARY_DETAILS, merged.summaryDetail, DEFAULT_SETTINGS.summaryDetail),
    assistInstructions: typeof merged.assistInstructions === "string" ? cleanInstructions(merged.assistInstructions) : "",
  };
}

/** True inside the quiet window; a window that crosses midnight (22 to 7) wraps. Equal hours mean no window. */
export function inQuietHours(settings: Pick<Settings, "quietHours" | "quietFrom" | "quietTo">, now = new Date()): boolean {
  const { quietHours, quietFrom: from, quietTo: to } = settings;
  if (!quietHours || from === to) return false;
  const hour = now.getHours();
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** Every word must appear in the sender, address, subject or preview, case ignored. */
export function matchesQuery(message: Pick<Message, "from" | "subject" | "snippet">, query: string): boolean {
  const haystack = [message.from.name, message.from.email, message.subject, message.snippet].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

const KB = 1024;

export function fileSize(bytes: number | undefined): string {
  if (!bytes) return "";
  if (bytes < KB) return `${bytes} B`;
  if (bytes < KB * KB) return `${Math.round(bytes / KB)} KB`;
  return `${(bytes / KB / KB).toFixed(1)} MB`;
}

// Sizes scale the whole popup. Chrome caps extension popups at 600px tall, so the layout height shrinks as zoom grows.
// Labels are "size.<id>" in the dictionary.
export const SIZES: readonly { id: SizeId; zoom: number }[] = [
  { id: "small", zoom: 1 },
  { id: "medium", zoom: 1.1 },
  { id: "large", zoom: 1.2 },
  { id: "xlarge", zoom: 1.35 },
];
const BASE_HEIGHT = 580;
const MAX_POPUP_HEIGHT = 596;
const DEFAULT_SIZE_INDEX = 1;

/** `fitContent` views (sign-in) take their own height, up to the same limit; past it their body scrolls. */
export function sizeStyle(sizeId: SizeId, fitContent = false): { zoom: number; height?: number; maxHeight?: number } {
  const { zoom } = SIZES.find((s) => s.id === sizeId) ?? SIZES[DEFAULT_SIZE_INDEX];
  const limit = Math.floor(MAX_POPUP_HEIGHT / zoom);
  return fitContent ? { zoom, maxHeight: limit } : { zoom, height: Math.min(BASE_HEIGHT, limit) };
}

export function stepSize(sizeId: SizeId, delta: number): SizeId {
  const index = SIZES.findIndex((s) => s.id === sizeId);
  const next = Math.min(SIZES.length - 1, Math.max(0, (index === -1 ? DEFAULT_SIZE_INDEX : index) + delta));
  return SIZES[next].id;
}

const HOUR = 3_600_000;
const LATER_HOUR = 18;
const MORNING_HOUR = 8;
const WEEKEND_HOUR = 9;
const FALLBACK_SNOOZE_HOURS = 3;

function at(date: Date, days: number, hour: number): number {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  next.setHours(hour, 0, 0, 0);
  return next.getTime();
}

/** Snooze choices with real wake-up times for `now`. Late in the day, "Later today" becomes "In 3 hours". */
export function snoozeOptions(i18n: I18n, now = new Date()): SnoozeOption[] {
  const { t } = i18n;
  const day = now.getDay();
  const isWeekend = day === 0 || day === 6;
  const toSaturday = ((6 - day + 7) % 7) || 7;
  const toMonday = ((1 - day + 7) % 7) || 7;
  const later: SnoozeOption = now.getHours() < LATER_HOUR - 1
    ? { id: "later", label: t("snooze.laterToday"), until: at(now, 0, LATER_HOUR) }
    : { id: "later", label: t("snooze.inHours", { count: FALLBACK_SNOOZE_HOURS }), until: now.getTime() + FALLBACK_SNOOZE_HOURS * HOUR };
  return [
    later,
    { id: "tomorrow", label: t("snooze.tomorrow"), until: at(now, 1, MORNING_HOUR) },
    { id: "weekend", label: isWeekend ? t("snooze.nextWeekend") : t("snooze.thisWeekend"), until: at(now, toSaturday, WEEKEND_HOUR) },
    { id: "next-week", label: t("snooze.nextWeek"), until: at(now, toMonday, MORNING_HOUR) },
  ];
}

export function snoozeUntil(i18n: I18n, optionId: SnoozeOptionId, now = new Date()): number {
  return snoozeOptions(i18n, now).find((o) => o.id === optionId)?.until ?? now.getTime() + FALLBACK_SNOOZE_HOURS * HOUR;
}

export function gmailUrl(account?: Pick<Account, "email"> | null, message?: Pick<Message, "threadId"> | null,
  folder: "inbox" | "spam" | "drafts" | "starred" | `search/${string}` = "inbox"): string {
  const user = account?.email ? "?authuser=" + encodeURIComponent(account.email) : "";
  const hash = message?.threadId ? `#${folder}/${message.threadId}` : "#" + folder;
  return "https://mail.google.com/mail/u/" + user + hash;
}

/** How many starred messages or search results the popup lists per account. */
export const LIST_SIZE = 25;

/** Stored as the name of the Chrome profile account until its address is known; shown translated. */
export const CHROME_ACCOUNT_LABEL = "Chrome account";

/** A readable default name: the local part for Gmail addresses, the organisation for others. */
export function defaultLabel(email: string): string {
  if (!email) return CHROME_ACCOUNT_LABEL;
  const [local, domain = ""] = email.split("@");
  if (/^(gmail|googlemail)\.com$/i.test(domain)) return local;
  const name = domain.split(".").at(-2) ?? domain;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const THOUSAND = 1_000;
const TEN_THOUSAND = 10_000;
const MILLION = 1_000_000;

/** The account's name as shown: the stored placeholder for the Chrome account is translated. */
export function displayLabel(i18n: I18n, label: string): string {
  return label === CHROME_ACCOUNT_LABEL ? i18n.t("account.chromeAccount") : label;
}

/** "6,563" — exact, for the header and settings. */
export function fullCount(i18n: I18n, count: number): string {
  return new Intl.NumberFormat(i18n.locale).format(count);
}

/**
 * "6.5k" — short enough for tabs. Rounds down so a count is never overstated (999 stays 999, 9,999 is 9.9k).
 */
export function compactCount(i18n: I18n, count: number): string {
  if (i18n.lang === "zh-Hans") {
    return new Intl.NumberFormat(i18n.locale, { notation: "compact", maximumFractionDigits: 1, roundingMode: "floor" }).format(count);
  }
  if (count < THOUSAND) return String(count);
  if (count < TEN_THOUSAND) return `${(Math.floor(count / 100) / 10).toString()}k`;
  if (count < MILLION) return `${Math.floor(count / THOUSAND)}k`;
  return `${Math.floor(count / (MILLION / 10)) / 10}M`;
}
