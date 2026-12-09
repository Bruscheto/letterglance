import { createContext, useContext, useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import { ENGLISH, createI18n } from "./index.ts";
import type { I18n, MessageKey, Params } from "./index.ts";
import type { InterfaceLanguage } from "../shared/types.ts";

const I18nContext = createContext<I18n>(ENGLISH);
/** The language last shown, for the crash screen, which renders outside the popup's provider. */
let lastShown: I18n = ENGLISH;

export function lastI18n(): I18n {
  return lastShown;
}

/** The interface language for a setting, rebuilt only when the setting changes. */
export function useI18nFor(setting: InterfaceLanguage): I18n {
  return useMemo(() => createI18n(setting), [setting]);
}

export function I18nProvider({ value, children }: { value: I18n; children: ReactNode }) {
  lastShown = value;
  useEffect(() => {
    document.documentElement.lang = value.lang === "pseudo" ? "en" : value.lang;
  }, [value.lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

/** Fills placeholders with nodes, for sentences that hold a link, so a sentence is never split for translation. */
export function tRich(i18n: I18n, key: MessageKey, parts: Record<string, ReactNode>, params?: Params): ReactNode[] {
  return i18n.t(key, params).split(/(\{\w+\})/).map((piece, index) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    return name && name in parts ? <span key={index}>{parts[name]}</span> : piece;
  });
}
