import { useRef } from "react";
import { ArrowLeft, Bell, BookOpen, CaretDown, CircleHalf, Hash, SpeakerHigh } from "@phosphor-icons/react";
import { IconButton, Segmented } from "./ui.tsx";
import { AccountSettings } from "./AccountSettings.tsx";
import { AdvancedSettings } from "./AdvancedSettings.tsx";
import { AssistSettings } from "./AssistSettings.tsx";
import { PROVIDER_NAMES } from "../ai/prompts.ts";
import type { Assist } from "../ai/useAssist.ts";
import { playMailSound } from "../shared/mailSound.ts";
import { SIZES } from "../shared/model.ts";
import type { Account, AccountView, Capabilities, GlanceContext, Sender, Settings as SettingsData } from "../shared/types.ts";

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
const hourLabel = (hour: number): string => new Date(2000, 0, 1, hour).toLocaleTimeString("en-US", { hour: "numeric" });

function HourSelect({ label, value, onChange }: { label: string; value: number; onChange: (hour: number) => void }) {
  return (
    <select className="field select" aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {HOURS.map((hour) => <option key={hour} value={hour}>{hourLabel(hour)}</option>)}
    </select>
  );
}

function QuietHours({ settings, onChange }: { settings: SettingsData; onChange: (patch: Partial<SettingsData>) => void }) {
  return (
    <div>
      <Toggle label="Quiet hours" detail="No notifications or snooze reminders at these times. The badge still updates."
        checked={settings.quietHours} onChange={(quietHours) => onChange({ quietHours })} />
      {settings.quietHours && (
        <div className="quiet-range">
          <HourSelect label="Quiet from" value={settings.quietFrom} onChange={(quietFrom) => onChange({ quietFrom })} />
          <span>to</span>
          <HourSelect label="Quiet until" value={settings.quietTo} onChange={(quietTo) => onChange({ quietTo })} />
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
  const version = appVersion();
  const ref = useRef<HTMLElement>(null);
  const open = () => followOpening(ref.current);
  return (
    // The font and icon credits open on hover or keyboard focus, so the footer stays one quiet line.
    <footer className="credits" ref={ref} onPointerEnter={open} onFocus={open}>
      <p className="credits-line">
        Made by Bruscheto{version && `. Version ${version}`}
        <CaretDown size={10} weight="bold" className="credits-caret" aria-hidden="true" />
      </p>
      <div className="credits-more">
        <p>
          Set in <a href="https://www.brailleinstitute.org/freefont/" target="_blank" rel="noreferrer">Atkinson Hyperlegible Next</a> by
          the Braille Institute, with <a href="https://phosphoricons.com/" target="_blank" rel="noreferrer">Phosphor</a> icons.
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

const NOTIFY_DETAIL: Record<SettingsData["notify"], string> = {
  needs: "Only mail that needs you, by the same rule as the inbox and the badge.",
  all: "Every new message, newsletters and receipts included.",
  people: "Leaves out newsletters, receipts and other automated mail.",
  off: "No new mail notifications or sound. The badge still updates.",
};

export function Settings({ accounts, settings, capabilities, glance, assist, onBack, onForgetSender, onAddAccount, onUpdateAccount, onMoveAccount, onRemoveAccount, onReconnect, onChange }: SettingsProps) {
  return (
    <div className="settings">
      <div className="bar">
        <IconButton label="Back to inbox" shortcut="Esc" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <h2 className="bar-title">Settings</h2>
      </div>
      <div className="settings-scroll">
        <AccountSettings accounts={accounts} capabilities={capabilities} glance={glance} onForgetSender={onForgetSender} onAdd={onAddAccount} onUpdate={onUpdateAccount}
          onMove={onMoveAccount} onRemove={onRemoveAccount} onReconnect={onReconnect} />

        <section className="settings-group">
          <h3 className="settings-title"><Hash aria-hidden="true" />Toolbar badge</h3>
          <div className="card card-pad">
            <p className="field-label">Count on the toolbar icon</p>
            <Segmented label="Badge count" value={settings.badge} onChange={(badge) => onChange({ badge })}
              options={[{ value: "needs", label: "Needs you" }, { value: "all", label: "All unread" }, { value: "people", label: "From people" }, { value: "off", label: "Off" }]} />
            <p className="setting-detail">“Needs you” clears after you see the messages here.</p>
          </div>
        </section>

        <section className="settings-group">
          <h3 className="settings-title"><Bell aria-hidden="true" />Notifications</h3>
          <div className="card notification-settings">
            <div className="card-pad">
              <p className="field-label">Notify me about</p>
              <Segmented label="Notify me" value={settings.notify} onChange={(notify) => onChange({ notify })}
                options={[{ value: "needs", label: "Needs you" }, { value: "all", label: "All mail" }, { value: "people", label: "From people" }, { value: "off", label: "Off" }]} />
              <p className="setting-detail">{NOTIFY_DETAIL[settings.notify]}</p>
            </div>
            <div className="card-pad">
              <p className="field-label sound-label"><SpeakerHigh size={15} aria-hidden="true" />New mail sound</p>
              <Segmented<SettingsData["mailSound"]> label="New mail sound" value={settings.mailSound}
                options={[{ value: "yaru", label: "Yaru" }, { value: "ocean", label: "Ocean" }, { value: "oxygen", label: "Oxygen" }]}
                onChange={(mailSound) => { onChange({ mailSound }); playMailSound(mailSound); }} />
            </div>
            <QuietHours settings={settings} onChange={onChange} />
          </div>
        </section>

        <section className="settings-group">
          <h3 className="settings-title"><BookOpen aria-hidden="true" />Reading</h3>
          <div className="card">
            <Toggle label="Mark as read when I open a preview" detail="When off, mail stays unread until you mark it as read."
              checked={settings.markOnOpen} onChange={(markOnOpen) => onChange({ markOnOpen })} />
          </div>
        </section>

        <AssistSettings assist={assist} language={settings.summaryLanguage} onLanguage={(summaryLanguage) => onChange({ summaryLanguage })} />

        <section className="settings-group">
          <h3 className="settings-title"><CircleHalf aria-hidden="true" />Appearance</h3>
          <div className="card card-pad">
            <p className="field-label">Popup size</p>
            <Segmented label="Size" value={settings.size} onChange={(size) => onChange({ size })}
              options={SIZES.map((s) => ({ value: s.id, label: s.label }))} />
            <p className="setting-detail">Scales text and controls. You can also press + or − anywhere in Letterglance.</p>
            <p className="field-label">Color theme</p>
            <Segmented label="Theme" value={settings.theme} onChange={(theme) => onChange({ theme })}
              options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
          </div>
        </section>

        <AdvancedSettings settings={settings} assist={assist} onChange={onChange} />

        <p className="privacy">Letterglance reads the sender, subject and preview of unread mail. Mail goes straight from Google to this browser and is never sent to a Letterglance server.
          {assist.view && (assist.explainOn
            ? ` With Assist on, the messages you choose to summarize or reply to, and the previews of up to 5 messages that need you each time the popup opens, are sent to ${PROVIDER_NAMES[assist.view.provider]}.`
            : ` With Assist on, only the messages you choose to summarize or reply to are sent to ${PROVIDER_NAMES[assist.view.provider]}.`)}
        </p>
        <Credits />
      </div>
    </div>
  );
}
