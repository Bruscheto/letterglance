/**
 * The shortcut that opens Letterglance from other apps: its introduction in the inbox, its row in Settings and the
 * steps to change it. Only Chrome's own page can do that.
 */
import { useEffect, useState } from "react";
import { Keyboard, X } from "@phosphor-icons/react";
import { IconButton, Kbd } from "./ui.tsx";
import { Sheet } from "./Sheet.tsx";
import { knownAnyAppShortcut, readAnyAppShortcut } from "../extension/anyAppShortcut.ts";
import type { AnyAppShortcut } from "../extension/anyAppShortcut.ts";
import { tRich, useI18n } from "../i18n/react.tsx";

const SHORTCUTS_PAGE = "chrome://extensions/shortcuts";

/** Null when Chrome doesn't know the command, and always in the web prototype. */
function useAnyAppShortcut(): AnyAppShortcut | null {
  const [shortcut, setShortcut] = useState(knownAnyAppShortcut);
  useEffect(() => {
    // The keys may have been changed since the popup opened.
    void readAnyAppShortcut().then(setShortcut);
  }, []);
  return shortcut;
}

function ShortcutSteps({ shortcut, onClose }: { shortcut: AnyAppShortcut; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <Sheet title={t("settings.openAnywhere")} onClose={onClose} actions={(
      <button type="button" className="primary-btn compact" onClick={() => chrome.tabs.create({ url: SHORTCUTS_PAGE })}>{t("anyApp.openPage")}</button>
    )}>
      <p className="sheet-text">{shortcut.keys ? tRich(i18n, "anyApp.now", { keys: <Kbd>{shortcut.keys}</Kbd> }) : t("anyApp.nowUnset")}</p>
      <ol className="sheet-text steps">
        <li>{t("anyApp.step1")}</li>
        <li>{t("anyApp.step2", { name: shortcut.name })}</li>
        <li>{t("anyApp.step3")}</li>
      </ol>
      <p className="sheet-text">{t("anyApp.note")}</p>
    </Sheet>
  );
}

/** Says once, above the inbox, that the shortcut exists. */
export function AnyAppHint({ onDismiss }: { onDismiss: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const shortcut = useAnyAppShortcut();
  const [stepsOpen, setStepsOpen] = useState(false);
  if (!shortcut) return null;
  return (
    <>
      <div className="hint" role="note">
        <p>{shortcut.keys ? tRich(i18n, "anyApp.hint", { keys: <Kbd>{shortcut.keys}</Kbd> }) : t("anyApp.hintUnset")}</p>
        <button type="button" className="text-btn" onClick={() => setStepsOpen(true)}>{t("anyApp.how")}</button>
        <IconButton label={t("list.hideTip")} onClick={onDismiss}><X size={13} /></IconButton>
      </div>
      {stepsOpen && <ShortcutSteps shortcut={shortcut} onClose={() => { setStepsOpen(false); onDismiss(); }} />}
    </>
  );
}

export function AnyAppSetting() {
  const { t } = useI18n();
  const shortcut = useAnyAppShortcut();
  const [stepsOpen, setStepsOpen] = useState(false);
  if (!shortcut) return null;
  return (
    <section className="settings-group">
      <h3 className="settings-title"><Keyboard aria-hidden="true" />{t("settings.shortcut")}</h3>
      <div className="card">
        <div className="setting background-check">
          <span>
            <span className="setting-label">{t("settings.openAnywhere")}</span>
            <span className="setting-detail">{shortcut.keys || t("settings.shortcutUnset")}</span>
          </span>
          <button type="button" className="text-btn" onClick={() => setStepsOpen(true)}>{t("anyApp.how")}</button>
        </div>
      </div>
      {stepsOpen && <ShortcutSteps shortcut={shortcut} onClose={() => setStepsOpen(false)} />}
    </section>
  );
}
