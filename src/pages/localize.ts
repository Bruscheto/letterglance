/**
 * The sign-in pages show text in the interface language chosen in Settings. Their markup holds English with a
 * data-i18n key per element; this fills in the chosen language and reveals the page (hidden until then, so a
 * Chinese reader never sees English flash first).
 */
import { readShared } from "../shared/store.ts";
import { ENGLISH, createI18n } from "../i18n/index.ts";
import type { I18n, MessageKey } from "../i18n/index.ts";

export async function localizePage(titleKey: MessageKey): Promise<I18n> {
  const i18n = await readShared().then((shared) => createI18n(shared.settings.interfaceLanguage), () => ENGLISH);
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((element) => {
    element.textContent = i18n.t(element.dataset.i18n as MessageKey);
  });
  document.title = i18n.t("pages.title", { page: i18n.t(titleKey) });
  document.documentElement.lang = i18n.lang === "pseudo" ? "en" : i18n.lang;
  document.documentElement.dataset.ready = "";
  return i18n;
}
