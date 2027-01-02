import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Bell, BookOpen, CaretDown, CaretRight, Check, CircleHalf, Globe, Keyboard, Hash, ShieldCheck, SpeakerHigh } from "@phosphor-icons/react";
import { SelectField, FieldLabel, IconButton, Menu, onMenuTriggerPointerDown, Segmented, SwitchRow } from "./ui.tsx";
import { InfoTip } from "./InfoTip.tsx";
import { AccountSettings } from "./AccountSettings.tsx";
import { AdvancedSettings } from "./AdvancedSettings.tsx";
import { AssistSettings } from "./AssistSettings.tsx";
import { AboutSheet } from "./DataSheets.tsx";
import type { Assist } from "../ai/useAssist.ts";
import { QUICK_COMMAND } from "../extension/messages.ts";
import { playMailSound } from "../shared/mailSound.ts";
import { INTERFACE_LANGUAGES, SIZES } from "../shared/model.ts";
import { hourLabel, relativeTime } from "../shared/time.ts";
import type { Account, AccountView, BackgroundCheck as BackgroundCheckState, GlanceContext, InterfaceLanguage, Sender, Settings as SettingsData } from "../shared/types.ts";
import { resolveLang } from "../i18n/index.ts";
import type { MessageKey } from "../i18n/index.ts";
import { tRich, useI18n } from "../i18n/react.tsx";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function HourSelect({ label, value, onChange }: { label: string; value: number; onChange: (hour: number) => void }) {
  const i18n = useI18n();
  return (
    <SelectField aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {HOURS.map((hour) => <option key={hour} value={hour}>{hourLabel(i18n, hour)}</option>)}
    </SelectField>
  );
}

function QuietHours({ settings, onChange }: { settings: SettingsData; onChange: (patch: Partial<SettingsData>) => void }) {
  const { t } = useI18n();
  return (
    <div>
      <SwitchRow label={t("settings.quiet")} info={t("settings.quietDetail")}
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

/** Shows that mail is checked while the popup is closed, and lets the user see whether notifications get through. */
function BackgroundCheck({ check, now, onTest }: { check: BackgroundCheckState; now: number; onTest: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const checked = check.at === null ? t("settings.backgroundNever") : t("status.checked", { time: relativeTime(i18n, check.at, now) });
  return (
    <div className="setting background-check">
      <span>
        <span className="setting-name">
          <span className="setting-label">{t("settings.background")}</span>
          <InfoTip label={t("settings.background")} text={t("settings.backgroundDetail")} />
        </span>
        <span className="setting-detail">{check.behind === null ? checked : t("settings.backgroundBehind", { account: check.behind, status: checked })}</span>
      </span>
      <button type="button" className="text-btn" onClick={onTest}>{t("settings.testNotification")}</button>
    </div>
  );
}

/** The extension's version; the web prototype has no manifest. */
function appVersion(): string | null {
  return typeof chrome !== "undefined" && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : null;
}

/**
 * The shortcut that works in other apps. Only Chrome's own page can change it, and it is unset when another
 * extension already had the keys. The web prototype has no such shortcut.
 */
function OpenAnywhere() {
  const { t } = useI18n();
  const [keys, setKeys] = useState<string | null>(null);
  useEffect(() => {
    if (typeof chrome === "undefined" || !chrome.commands) return;
    chrome.commands.getAll().then((all) => setKeys(all.find((c) => c.name === QUICK_COMMAND)?.shortcut ?? ""),
      (error: unknown) => console.warn("Letterglance could not read its shortcuts", error));
  }, []);
  if (keys === null) return null;
  return (
    <section className="settings-group">
      <h3 className="settings-title"><Keyboard aria-hidden="true" />{t("settings.shortcut")}</h3>
      <div className="card">
        <div className="setting background-check">
          <span>
            <span className="setting-name">
              <span className="setting-label">{t("settings.openAnywhere")}</span>
              <InfoTip label={t("settings.openAnywhere")} text={t("settings.openAnywhereDetail")} />
            </span>
            <span className="setting-detail">{keys || t("settings.shortcutUnset")}</span>
          </span>
          <button type="button" className="text-btn" onClick={() => chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}>{t("settings.changeShortcut")}</button>
        </div>
      </div>
    </section>
  );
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
  glance: Record<string, GlanceContext>;
  assist: Assist;
  backgroundCheck: BackgroundCheckState;
  now: number;
  onTestNotification: () => void;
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
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = [
    { id: "browser" as const, name: t("settings.followBrowser", { language: browserName }) },
    ...INTERFACE_LANGUAGES,
  ];
  const current = options.find((option) => option.id === value) ?? options[0];
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <section className="settings-group language-setting"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
        event.preventDefault();
        if (!open) return setOpen(true);
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
        const index = items.findIndex((item) => item === event.target);
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next].focus();
      }}>
      <h3>
        <button type="button" ref={trigger} className="language-trigger" aria-haspopup="menu" aria-expanded={open}
          onPointerDown={onMenuTriggerPointerDown} onClick={() => setOpen(!open)}>
          <Globe size={15} aria-hidden="true" />{t("settings.language")}
          <span>{current.name}</span>
          <CaretDown size={13} aria-hidden="true" />
        </button>
      </h3>
      {open && (
        <Menu label={t("settings.language")} onClose={close}>
          {options.map(({ id, name }) => (
            <button type="button" key={id} role="menuitemradio" aria-checked={id === current.id} tabIndex={-1}
              lang={id === "browser" || id === "pseudo" ? undefined : id}
              onClick={() => { close(); onChange(id); }}>
              {name}
              {id === current.id && <Check size={14} weight="bold" aria-hidden="true" />}
            </button>
          ))}
        </Menu>
      )}
    </section>
  );
}

export function Settings({ accounts, settings, glance, assist, backgroundCheck, now, onTestNotification, onBack, onForgetSender, onAddAccount, onUpdateAccount, onMoveAccount, onRemoveAccount, onReconnect, onChange }: SettingsProps) {
  const { t } = useI18n();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [current,setCurrent]=useState(0);
  const scroller=useRef<HTMLDivElement>(null);
  const sections=["sky.accounts","sky.alerts","sky.general","sky.more"] as const;
  const jump=(index:number)=>{
    const parent=scroller.current;
    const block=parent?.querySelectorAll<HTMLElement>(".prefs-block")[index];
    if(parent && block){
      parent.scrollTo({top:block.offsetTop,behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth"});
    }
  };
  const readSection=()=>{
    const parent=scroller.current;
    if(!parent)return;
    const blocks=[...parent.querySelectorAll<HTMLElement>(".prefs-block")];
    const end=parent.scrollTop+parent.clientHeight>=parent.scrollHeight-2;
    setCurrent(end?sections.length-1:Math.max(0,blocks.findLastIndex(el=>el.offsetTop<=parent.scrollTop+14)));
  };
  return (
    <div className="settings">
      <div className="bar">
        <IconButton label={t("common.backToInbox")} shortcut="Esc" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <h2 className="bar-title">{t("settings.title")}</h2>
      </div>
      <nav className="preference-nav" aria-label={t("settings.title")}>
        {sections.map((name,i)=><button type="button" key={name} aria-current={current===i?"location":undefined} onClick={()=>jump(i)}>{t(name)}</button>)}
      </nav>
      <div className="settings-scroll" ref={scroller} onScroll={readSection}>
        <div className="prefs-block">
        <AccountSettings badgeOff={settings.badge === "off"} notifyOff={settings.notify === "off"} accounts={accounts} glance={glance} onForgetSender={onForgetSender} onAdd={onAddAccount} onUpdate={onUpdateAccount}
          onMove={onMoveAccount} onRemove={onRemoveAccount} onReconnect={onReconnect} />
        </div>
        <div className="prefs-block">
        <section className="settings-group">
          <div className="settings-heading">
            <h3 className="settings-title"><Hash aria-hidden="true" />{t("settings.badge")}</h3>
            <InfoTip label={t("settings.badgeLabel")} text={t("settings.badgeDetail") + " " + t("settings.needsRule")} />
          </div>
            <Segmented label={t("settings.badgeLabel")} value={settings.badge} onChange={(badge) => onChange({ badge })}
              options={[{ value: "needs", label: t("settings.needsYou") }, { value: "all", label: t("settings.allUnread") },
                { value: "people", label: t("settings.fromPeople") }, { value: "off", label: t("settings.off") }]} />
        </section>

        <section className="settings-group">
          <h3 className="settings-title"><Bell aria-hidden="true" />{t("settings.notifications")}</h3>
          <div className="card notification-settings">
            <div className="card-pad">
              <FieldLabel label={t("settings.notifyLabel")} info={[t("settings.notifyScope"), t(NOTIFY_DETAIL[settings.notify]), settings.notify === "needs" && t("settings.needsRule")].filter(Boolean).join(" ")} />
              <Segmented label={t("settings.notifyMe")} value={settings.notify} onChange={(notify) => onChange({ notify })}
                options={[{ value: "needs", label: t("settings.needsYou") }, { value: "all", label: t("settings.allMail") },
                  { value: "people", label: t("settings.fromPeople") }, { value: "off", label: t("settings.off") }]} />
            </div>
            <div className="card-pad">
              <p className="field-label sound-label"><SpeakerHigh size={15} aria-hidden="true" />{t("settings.sound")}</p>
              <Segmented<SettingsData["mailSound"]> label={t("settings.sound")} value={settings.mailSound}
                options={[{ value: "yaru", label: "Yaru" }, { value: "ocean", label: "Ocean" }, { value: "oxygen", label: "Oxygen" }]}
                onChange={(mailSound) => { onChange({ mailSound }); playMailSound(mailSound); }} />
            </div>
            <QuietHours settings={settings} onChange={onChange} />
            <BackgroundCheck check={backgroundCheck} now={now} onTest={onTestNotification} />
          </div>
        </section>

        </div>
        <div className="prefs-block">
        <section className="settings-group">
          <h3 className="settings-title"><BookOpen aria-hidden="true" />{t("settings.reading")}</h3>
          <div className="card">
            <SwitchRow label={t("settings.markOnOpen")}
              checked={settings.markOnOpen} onChange={(markOnOpen) => onChange({ markOnOpen })} />
            <SwitchRow label={t("settings.checkSpam")} info={t("settings.checkSpamDetail")}
              checked={settings.checkSpam} onChange={(checkSpam) => onChange({ checkSpam })} />
          </div>
        </section>

        <OpenAnywhere />

        <LanguageSettings value={settings.interfaceLanguage} onChange={(interfaceLanguage) => onChange({ interfaceLanguage })} />

        <section className="settings-group">
          <h3 className="settings-title"><CircleHalf aria-hidden="true" />{t("settings.appearance")}</h3>
          <div className="card card-pad">
            <FieldLabel label={t("settings.size")} info={t("settings.sizeDetail")} />
            <Segmented label={t("settings.sizeShort")} value={settings.size} onChange={(size) => onChange({ size })}
              options={SIZES.map((s) => ({ value: s.id, label: t(`size.${s.id}`) }))} />
            <p className="field-label">{t("settings.theme")}</p>
            <Segmented label={t("settings.themeShort")} value={settings.theme} onChange={(theme) => onChange({ theme })}
              options={[{ value: "system", label: t("settings.themeSystem") }, { value: "light", label: t("settings.themeLight") },
                { value: "dark", label: t("settings.themeDark") }]} />
          </div>
        </section>

        </div>
        <div className="prefs-block">
        <AssistSettings assist={assist} language={settings.summaryLanguage} onLanguage={(summaryLanguage) => onChange({ summaryLanguage })} />

        <AdvancedSettings settings={settings} assist={assist} onChange={onChange} />

        <button type="button" className="about-row" onClick={() => setAboutOpen(true)}>
          <ShieldCheck size={15} aria-hidden="true" />
          <span>{t("about.title")}</span>
          <CaretRight size={12} weight="bold" aria-hidden="true" className="about-caret" />
        </button>
        {aboutOpen && <AboutSheet provider={assist.view?.provider ?? null} judgeOn={assist.judgeOn} onClose={() => setAboutOpen(false)} />}
        <Credits />
        </div>
      </div>
    </div>
  );
}
