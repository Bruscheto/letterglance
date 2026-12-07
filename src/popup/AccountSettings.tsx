import { useState } from "react";
import { ArrowDown, ArrowUp, CaretRight, Plus, WarningCircle } from "@phosphor-icons/react";
import { IconButton, Swatch } from "./ui.tsx";
import { ACCOUNT_COLORS, fullCount } from "../shared/model.ts";
import { PRIMARY_ID } from "../shared/store.ts";
import type { Account, AccountView, Capabilities } from "../shared/types.ts";

function MiniToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="mini-toggle">
      <span>{label}</span>
      <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function RemoveConfirm({ account, onConfirm, onCancel }: { account: AccountView; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="confirm" role="alertdialog" aria-label={`Remove ${account.label}`}>
      <p><strong>Remove {account.label}?</strong> Its mail stops showing in Letterglance. Nothing changes in Gmail, and you can add it again later.</p>
      <div className="confirm-actions">
        <button type="button" className="danger-btn" onClick={onConfirm}>Remove</button>
        <button type="button" className="text-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

interface AccountRowProps {
  account: AccountView;
  index: number;
  count: number;
  expanded: boolean;
  canRemove: boolean;
  onToggle: () => void;
  onUpdate: (patch: Partial<Account>) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
  onReconnect: () => void;
}

function AccountRow({ account, index, count, expanded, canRemove, onToggle, onUpdate, onMove, onRemove, onReconnect }: AccountRowProps) {
  const [label, setLabel] = useState(account.label);
  const [confirming, setConfirming] = useState(false);
  const commit = () => {
    const next = label.trim();
    if (!next) setLabel(account.label);
    else if (next !== account.label) onUpdate({ label: next });
  };

  return (
    <li className={"account-row" + (expanded ? " is-open" : "")}>
      <button type="button" className="account-summary" aria-expanded={expanded} onClick={onToggle}>
        <Swatch color={account.color} />
        <span className="account-names">
          <span className="setting-label">{account.label}</span>
          <span className="setting-detail">{account.email || "Chrome profile account"}</span>
        </span>
        {account.status === "reconnect" ? (
          <span className="warn"><WarningCircle size={14} weight="fill" /> Signed out</span>
        ) : (
          <span className="account-meta">{fullCount(account.unread)} unread</span>
        )}
        <CaretRight size={13} className="caret" />
      </button>

      {expanded && (
        <div className="account-edit">
          <label className="field">
            <span>Name</span>
            <input value={label} maxLength={24} onChange={(e) => setLabel(e.target.value)} onBlur={commit}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </label>
          <div className="field">
            <span>Color</span>
            <div className="swatches" role="radiogroup" aria-label="Account color">
              {ACCOUNT_COLORS.map((color) => (
                <button key={color} type="button" role="radio" aria-checked={account.color === color}
                  aria-label={color} title={color.charAt(0).toUpperCase() + color.slice(1)}
                  className="swatch-pick" data-color={color} onClick={() => onUpdate({ color })} />
              ))}
            </div>
          </div>
          <div className="mini-toggles">
            <MiniToggle label="Count in toolbar badge" checked={account.badge} onChange={(badge) => onUpdate({ badge })} />
            <MiniToggle label="Notify me about new mail" checked={account.notify} onChange={(notify) => onUpdate({ notify })} />
          </div>

          {confirming ? (
            <RemoveConfirm account={account} onConfirm={onRemove} onCancel={() => setConfirming(false)} />
          ) : (
            <div className="account-edit-actions">
              {count > 1 && (
                <>
                  <span className="field-name">Order</span>
                  <span className="order">
                    <IconButton label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp size={14} /></IconButton>
                    <IconButton label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown size={14} /></IconButton>
                  </span>
                </>
              )}
              <span className="account-edit-end">
                {account.status === "reconnect" && <button type="button" className="text-btn" onClick={onReconnect}>Sign in again</button>}
                {canRemove ? (
                  <button type="button" className="text-btn remove-btn" onClick={() => setConfirming(true)}>Remove…</button>
                ) : (
                  <span className="setting-detail">Uses your Chrome sign-in</span>
                )}
              </span>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

interface AccountSettingsProps {
  accounts: AccountView[];
  capabilities: Capabilities;
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<Account>) => void;
  onMove: (id: string, delta: number) => void;
  onRemove: (id: string) => void;
  onReconnect: (id: string) => void;
}

export function AccountSettings({ accounts, capabilities, onAdd, onUpdate, onMove, onRemove, onReconnect }: AccountSettingsProps) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="settings-group">
      <h3 className="settings-title">Accounts</h3>
      <ul className="card">
        {accounts.map((account, index) => (
          <AccountRow key={account.id} account={account} index={index} count={accounts.length} expanded={open === account.id}
            canRemove={account.id !== PRIMARY_ID || capabilities.removePrimary}
            onToggle={() => setOpen(open === account.id ? null : account.id)}
            onUpdate={(patch) => onUpdate(account.id, patch)}
            onMove={(delta) => onMove(account.id, delta)}
            onRemove={() => {
              setOpen(null);
              onRemove(account.id);
            }}
            onReconnect={() => onReconnect(account.id)} />
        ))}
        <li>
          <button type="button" className="account-summary add" onClick={onAdd}>
            <Plus size={14} className="add-plus" />
            <span className="setting-label">Add Gmail account</span>
          </button>
        </li>
      </ul>
      {accounts.length > 1 && <p className="settings-note">The order here is the order of the tabs and of the 1–9 shortcuts.</p>}
    </section>
  );
}
