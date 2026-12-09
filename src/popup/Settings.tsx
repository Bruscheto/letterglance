import { useRef } from "react";
import { ArrowLeft, Bell, BookOpen, CaretDown, CircleHalf, Globe, Hash, SpeakerHigh } from "@phosphor-icons/react";
import { IconButton, Segmented } from "./ui.tsx";
import { AccountSettings } from "./AccountSettings.tsx";
import { AdvancedSettings } from "./AdvancedSettings.tsx";
import { AssistSettings } from "./AssistSettings.tsx";
import { PROVIDER_NAMES } from "../ai/prompts.ts";
import type { Assist } from "../ai/useAssist.ts";
import { playMailSound } from "../shared/mailSound.ts";
import { INTERFACE_LANGUAGES, SIZES } from "../shared/model.ts";
import { hourLabel } from "../shared/time.ts";
import type { Account, AccountView, Capabilities, GlanceContext, InterfaceLanguage, Sender, Settings as SettingsData } from "../shared/types.ts";
import { resolveLang } from "../i18n/index.ts";
import type { MessageKey } from "../i18n/index.ts";
import { tRich, useI18n } from "../i18n/react.tsx";

function Toggle({ label, detail, checked, onChange }: { label: string; detail?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="setting">
      <span>
        <span className="setting-label">{label}</span>
        {detail && <span className="setting-detail">{detail}</span>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function HourSelect({ label, value, onChange }: { label: string; value: number; onChange: (hour: number) => void }) {
  const i18n = useI18n();
  return (
    <select className="field select" aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {HOURS.map((hour) => <option key={hour} value={hour}>{hourLabel(i18n, hour)}</option>)}
    </select>
  );
}

function QuietHours({ settings, onChange }: { settings: SettingsData; onChange: (patch: Partial<SettingsData>) => void }) {
  const { t } = useI18n();
  return (
    <div>
      <Toggle label={t("settings.quiet")} detail={t("settings.quietDetail")}
        checked={settings.quietHours} onChange={(quietHours) => onChange({ quietHours })} />
      {settings.quietHours && (
        <div className="quiet-range">
          <HourSelect label={t("settings.quietFrom")} value={settings.quietFrom} onChange={(quietFrom) => onChange({ quietFrom })} />
          <span>{t("settings.quietTo")}</span>
          <HourSelect label={t("settings.quietUntil")} value={settings.quietTo} onChange={(quietTo) => onChange({ quietTo })} />
        </div>
      )}
    </div>
  );
}

/** The extension's version; the web prototype has no manifest. */
function appVersion(): string | null {
  return typeof chrome !== "undefined" && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : null;
}

/** Matches the .credits-more transition, so the scroll follows the line as it opens. */
const CREDITS_OPEN_MS = 260;

/** Keeps the footer in view while it opens at the bottom of the settings scroller. */
function followOpening(footer: HTMLElement | null): void {
  const scroller = footer?.closest(".settings-scroll");
  if (!footer || !scroller) return;
  const until = performance.now() + CREDITS_OPEN_MS;
  const step = () => {
    const overflow = footer.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
    if (overflow > 0) scroller.scrollTop += overflow;
    if (performance.now() < until) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function Credits() {
  const i18n = useI18n();
  const { t } = i18n;
  const version = appVersion();
  const ref = useRef<HTMLElement>(null);
  const open = () => followOpening(ref.current);
  return (
    // The font and icon credits open on hover or keyboard focus, so the footer stays one quiet line.
    <footer className="credits" ref={ref} onPointerEnter={open} onFocus={open}>
      <p className="credits-line">
        {version ? t("settings.madeByVersion", { version }) : t("settings.madeBy")}
        <CaretDown size={10} weight="bold" className="credits-caret" aria-hidden="true" />
      </p>
      <div className="credits-more">
        <p>
          {tRich(i18n, "settings.credits", {
            font: <a href="https://www.brailleinstitute.org/freefont/" target="_blank" rel="noreferrer">Atkinson Hyperlegible Next</a>,
            icons: <a href="https://phosphoricons.com/" target="_blank" rel="noreferrer">Phosphor</a>,
          })}
        </p>
      </div>
    </footer>
  );
}

interface SettingsProps {
  accounts: AccountView[];
  settings: SettingsData;
  capabilities: Capabilities;
  glance: Record<string, GlanceContext>;
  assist: Assist;
  onBack: () => void;
  onForgetSender: (accountId: string, sender: Sender) => void;
  onAddAccount: () => void;
  onUpdateAccount: (id: string, patch: Partial<Account>) => void;
  onMoveAccount: (id: string, delta: number) => void;
  onRemoveAccount: (id: string) => void;
  onReconnect: (id: string) => void;
  onChange: (patch: Partial<SettingsData>) => void;
}

const NOTIFY_DETAIL: Record<SettingsData["notify"], MessageKey> = {
  needs: "settings.notifyDetail.needs",
  all: "settings.notifyDetail.all",
  people: "settings.notifyDetail.people",
  off: "settings.notifyDetail.off",
};

/** Each language in its own name, so a language the user can't read still shows the way back. */
function LanguageSettings({ value, onChange }: { value: InterfaceLanguage; onChange: (value: InterfaceLanguage) => void }) {
  const { t } = useI18n();
  const browser = resolveLang("browser");
  const browserName = INTERFACE_LANGUAGES.find((l) => l.id === browser)?.name ?? "English";
  return (
    <section className="settings-group">
      <h3 className="settings-title"><Globe aria-hidden="true" />{t("settings.language")}</h3>
      <div className="card card-pad">
        <select className="field select" aria-label={t("settings.language")} value={value}
          onChange={(e) => onChange(e.target.value as InterfaceLanguage)}>
          <option value="browser">{t("settings.followBrowser", { language: browserName })}</option>
          {INTERFACE_LANGUAGES.map((l) => <option key={l.id} value={l.id} lang={l.id === "pseudo" ? undefined : l.id}>{l.name}</option>)}
        </select>
      </div>
    </section>
  );
}

export function Settings({ accounts, settings, capabilities, glance, assist, onBack, onForgetSender, onAddAccount, onUpdateAccount, onMoveAccount, onRemoveAccount, onReconnect, onChange }: SettingsProps) {
  const { t } = useI18n();
  const provider = assist.view && PROVIDER_NAMES[assist.view.provider];
  return (
    <div className="settings">
      <div className="bar">
        <IconButton label={t("common.backToInbox")} shortcut="Esc" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <h2 className="bar-title">{t("settings.title")}</h2>
      </div>
      <div className="settings-scroll">
        <AccountSettings accounts={accounts} capabilities={capabilities} glance={glance} onForgetSender={onForgetSender} onAdd={onAddAccount} onUpdate={onUpdateAccount}
          onMove={onMoveAccount} onRemove={onRemoveAccount} onReconnect={onReconnect} />

        <section className="settings-group">
          <h3 className="settings-title"><Hash aria-hidden="true" />{t("settings.badge")}</h3>
          <div className="card card-pad">
            <p className="field-label">{t("settings.badgeLabel")}</p>
            <Segmented label={t("settings.badgeCount")} value={settings.badge} onChange={(badge) => onChange({ badge })}
              options={[{ value: "needs", label: t("settings.needsYou") }, { value: "all", label: t("settings.allUnread") },
                { value: "people", label: t("settings.fromPeople") }, { value: "off", label: t("settings.off") }]} />
            <p className="setting-detail">{t("settings.badgeDetail")}</p>
          </div>
        </section>

        <section className="settings-group">
          <h3 className="settings-title"><Bell aria-hidden="true" />{t("settings.notifications")}</h3>
          <div className="card notification-settings">
            <div className="card-pad">
              <p className="field-label">{t("settings.notifyLabel")}</p>
              <Segmented label={t("settings.notifyMe")} value={settings.notify} onChange={(notify) => onChange({ notify })}
                options={[{ value: "needs", label: t("settings.needsYou") }, { value: "all", label: t("settings.allMail") },
                  { value: "people", label: t("settings.fromPeople") }, { value: "off", label: t("settings.off") }]} />
              <p className="setting-detail">{t(NOTIFY_DETAIL[settings.notify])}</p>
            </div>
            <div className="card-pad">
              <p className="field-label sound-label"><SpeakerHigh size={15} aria-hidden="true" />{t("settings.sound")}</p>
              <Segmented<SettingsData["mailSound"]> label={t("settings.sound")} value={settings.mailSound}
                options={[{ value: "yaru", label: "Yaru" }, { value: "ocean", label: "Ocean" }, { value: "oxygen", label: "Oxygen" }]}
                onChange={(mailSound) => { onChange({ mailSound }); playMailSound(mailSound); }} />
            </div>
            <QuietHours settings={settings} onChange={onChange} />
          </div>
        </section>

        <section className="settings-group">
          <h3 className="settings-title"><BookOpen aria-hidden="true" />{t("settings.reading")}</h3>
          <div className="card">
            <Toggle label={t("settings.markOnOpen")} detail={t("settings.markOnOpenDetail")}
              checked={settings.markOnOpen} onChange={(markOnOpen) => onChange({ markOnOpen })} />
          </div>
        </section>

        <AssistSettings assist={assist} language={settings.summaryLanguage} onLanguage={(summaryLanguage) => onChange({ summaryLanguage })} />

        <LanguageSettings value={settings.interfaceLanguage} onChange={(interfaceLanguage) => onChange({ interfaceLanguage })} />

        <section className="settings-group">
          <h3 className="settings-title"><CircleHalf aria-hidden="true" />{t("settings.appearance")}</h3>
          <div className="card card-pad">
            <p className="field-label">{t("settings.size")}</p>
            <Segmented label={t("settings.sizeShort")} value={settings.size} onChange={(size) => onChange({ size })}
              options={SIZES.map((s) => ({ value: s.id, label: t(`size.${s.id}`) }))} />
            <p className="setting-detail">{t("settings.sizeDetail")}</p>
            <p className="field-label">{t("settings.theme")}</p>
            <Segmented label={t("settings.themeShort")} value={settings.theme} onChange={(theme) => onChange({ theme })}
              options={[{ value: "system", label: t("settings.themeSystem") }, { value: "light", label: t("settings.themeLight") },
                { value: "dark", label: t("settings.themeDark") }]} />
          </div>
        </section>

        <AdvancedSettings settings={settings} assist={assist} onChange={onChange} />

        <p className="privacy">
          {t("settings.privacy")}
          {provider && " " + t(assist.explainOn ? "settings.privacyExplain" : "settings.privacyAssist", { provider })}
        </p>
        <Credits />
      </div>
    </div>
  );
}
