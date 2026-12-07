import { ArrowLeft } from "@phosphor-icons/react";
import { IconButton } from "./ui.tsx";
import { AccountSettings } from "./AccountSettings.tsx";
import { SIZES } from "../shared/model.ts";
import type { Account, AccountView, Capabilities, Settings as SettingsData } from "../shared/types.ts";

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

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

interface SettingsProps {
  accounts: AccountView[];
  settings: SettingsData;
  capabilities: Capabilities;
  onBack: () => void;
  onAddAccount: () => void;
  onUpdateAccount: (id: string, patch: Partial<Account>) => void;
  onMoveAccount: (id: string, delta: number) => void;
  onRemoveAccount: (id: string) => void;
  onReconnect: (id: string) => void;
  onChange: (patch: Partial<SettingsData>) => void;
}

export function Settings({ accounts, settings, capabilities, onBack, onAddAccount, onUpdateAccount, onMoveAccount, onRemoveAccount, onReconnect, onChange }: SettingsProps) {
  return (
    <div className="settings">
      <div className="bar">
        <IconButton label="Back to inbox" shortcut="Esc" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <h2 className="bar-title">Settings</h2>
      </div>
      <div className="settings-scroll">
        <AccountSettings accounts={accounts} capabilities={capabilities} onAdd={onAddAccount} onUpdate={onUpdateAccount}
          onMove={onMoveAccount} onRemove={onRemoveAccount} onReconnect={onReconnect} />

        <section className="settings-group">
          <h3 className="settings-title">Toolbar badge</h3>
          <div className="card card-pad">
            <Segmented label="Badge count" value={settings.badge} onChange={(badge) => onChange({ badge })}
              options={[{ value: "all", label: "All unread" }, { value: "people", label: "From people" }, { value: "off", label: "Off" }]} />
            <p className="setting-detail">What the number on the toolbar icon counts.</p>
          </div>
        </section>

        <section className="settings-group">
          <h3 className="settings-title">Notifications</h3>
          <div className="card card-pad">
            <Segmented label="Notify me" value={settings.notify} onChange={(notify) => onChange({ notify })}
              options={[{ value: "all", label: "All mail" }, { value: "people", label: "From people" }, { value: "off", label: "Off" }]} />
            <p className="setting-detail">“From people” leaves out newsletters, receipts and other automated mail.</p>
          </div>
        </section>

        <section className="settings-group">
          <h3 className="settings-title">Reading</h3>
          <div className="card">
            <Toggle label="Mark as read when I open a preview" detail="When off, mail stays unread until you mark it as read."
              checked={settings.markOnOpen} onChange={(markOnOpen) => onChange({ markOnOpen })} />
          </div>
        </section>

        <section className="settings-group">
          <h3 className="settings-title">Appearance</h3>
          <div className="card card-pad">
            <p className="field-label">Size</p>
            <Segmented label="Size" value={settings.size} onChange={(size) => onChange({ size })}
              options={SIZES.map((s) => ({ value: s.id, label: s.label }))} />
            <p className="setting-detail">Scales text and controls. You can also press + or − anywhere in Letterglance.</p>
            <p className="field-label">Theme</p>
            <Segmented label="Theme" value={settings.theme} onChange={(theme) => onChange({ theme })}
              options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
          </div>
        </section>

        <p className="privacy">Letterglance reads the sender, subject and preview of unread mail. Mail goes straight from Google to this browser and is never sent to a Letterglance server.</p>
      </div>
    </div>
  );
}
