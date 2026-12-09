/**
 * Interface text. Every string Letterglance writes comes from a dictionary here, in the language chosen in
 * Settings or, by default, Chrome's. Works in the popup, the sign-in pages and the service worker (no DOM, no React).
 */
import { en } from "./en.ts";
import { zhHans } from "./zh-Hans.ts";
import type { InterfaceLanguage, Lang } from "../shared/types.ts";

export type MessageKey = keyof typeof en;
export type PluralForms = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;
export type Entry = string | PluralForms;
export type Dictionary = Record<MessageKey, Entry>;
export type Params = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: Params) => string;

export interface I18n {
  lang: Lang;
  /** BCP 47 locale for Intl: the browser's own when it is in the interface language, else that language's default. */
  locale: string;
  t: Translate;
}

const DICTIONARIES: Record<Exclude<Lang, "pseudo">, Dictionary> = { en, "zh-Hans": zhHans };
const DEFAULT_LOCALES: Record<Lang, string> = { en: "en-US", "zh-Hans": "zh-CN", pseudo: "en-US" };
const SIMPLIFIED_CHINESE = /^zh(?:$|-(?:cn|sg|hans)(?:-|$))/i;
const PSEUDO_GROWTH = 0.4;

const env = (import.meta as { env?: { DEV?: boolean; MODE?: string } }).env;
/** The pseudo-language is for finding overflow and unextracted text; never in the store build. */
export const PSEUDO_AVAILABLE = Boolean(env?.DEV || env?.MODE === "demo");

/** Chrome's interface language in the extension, the browser's language in the web prototype. */
export function browserLanguage(): string {
  try {
    return globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || "en";
  } catch {
    return "en";
  }
}

/** "Follow browser" becomes Simplified Chinese for zh, zh-CN, zh-SG and zh-Hans; everything else is English. */
export function resolveLang(setting: InterfaceLanguage, browser = browserLanguage()): Lang {
  if (setting === "pseudo") return PSEUDO_AVAILABLE ? "pseudo" : resolveLang("browser", browser);
  if (setting !== "browser") return setting;
  return SIMPLIFIED_CHINESE.test(browser) ? "zh-Hans" : "en";
}

function localeFor(lang: Lang, browser: string): string {
  const browserLang = lang === "zh-Hans" ? SIMPLIFIED_CHINESE.test(browser) : lang === "en" && /^en\b/i.test(browser);
  if (!browserLang) return DEFAULT_LOCALES[lang];
  try {
    return Intl.getCanonicalLocales(browser)[0] ?? DEFAULT_LOCALES[lang];
  } catch {
    return DEFAULT_LOCALES[lang];
  }
}

const ACCENTS: Record<string, string> = {
  a: "á", e: "é", i: "í", o: "ö", u: "ü", c: "ç", n: "ñ", y: "ý", A: "Á", E: "É", I: "Í", O: "Ö", U: "Ü", C: "Ç", N: "Ñ",
};

/** Marks and lengthens English so unextracted text (no brackets) and tight spots (ellipsis) stand out. */
export function pseudoText(text: string): string {
  const body = text.replace(/\{\w+\}|[aeiouycnAEIOUCN]/g, (m) => (m.length > 1 ? m : ACCENTS[m]));
  return `⟦${body}${"·".repeat(Math.ceil(text.length * PSEUDO_GROWTH))}⟧`;
}

function interpolate(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

const warned = new Set<string>();

export function createI18n(setting: InterfaceLanguage, browser = browserLanguage()): I18n {
  const lang = resolveLang(setting, browser);
  const locale = localeFor(lang, browser);
  const dictionary = lang === "pseudo" ? en : DICTIONARIES[lang];
  const plurals = new Intl.PluralRules(locale);
  const t: Translate = (key, params) => {
    const entry: Entry | undefined = dictionary[key] ?? en[key];
    if (entry === undefined) {
      if (env?.DEV && !warned.has(key)) {
        warned.add(key);
        console.warn(`Letterglance: no text for "${key}"`);
      }
      return key;
    }
    const text = typeof entry === "string" ? entry : (entry[plurals.select(Number(params?.count ?? 0))] ?? entry.other);
    return interpolate(lang === "pseudo" ? pseudoText(text) : text, params);
  };
  return { lang, locale, t };
}

/** English, for tests and for text that has to exist before settings are read. */
export const ENGLISH: I18n = createI18n("en", "en-US");
