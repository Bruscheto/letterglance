import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import { CaretDown, Check, DotsSixVertical, DotsThree, Plus, Users, WarningCircle } from "@phosphor-icons/react";
import { IconButton, Menu } from "./ui.tsx";
import { ACCOUNT_COLORS, fullCount } from "../shared/model.ts";
import { PRIMARY_ID } from "../shared/store.ts";
import type { Account, AccountView, Capabilities, GlanceContext, Sender } from "../shared/types.ts";
import { isComposing } from "./hooks.ts";
import { useI18n } from "../i18n/react.tsx";

function Avatar({ account }: { account: AccountView }) {
  const initial = [...(account.label || account.email || "?")][0].toUpperCase();
  return <span className="account-avatar" data-color={account.color} aria-hidden="true">{initial}</span>;
}

function Toggle({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="account-pref" title={detail}>
      <span>{label}</span>
      <input type="checkbox" role="switch" className="switch" aria-description={detail} checked={checked}
        onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Senders the user moved in or out of "needs you", saved as hidden labels in this account's Gmail. */
function AdjustedSenders({ context, onForget }: { context: GlanceContext | undefined; onForget: (sender: Sender) => void }) {
  const { t } = useI18n();
  const entries = [
    ...(context?.always ?? []).map((email) => ({ email, mode: t("accounts.alwaysShow") })),
    ...(context?.never ?? []).map((email) => ({ email, mode: t("row.doesntNeedMe") })),
  ];
  if (!entries.length) return null;
  return (
    <section className="account-section">
      <h4 className="account-section-title">{t("accounts.adjusted")}</h4>
      <ul className="senders">
        {entries.map(({ email, mode }) => (
          <li key={email} className="sender-row">
            <span className="account-names">
              <span className="sender-email">{email}</span>
              <span className="setting-detail">{mode}</span>
            </span>
            <button type="button" className="text-btn" onClick={() => onForget({ name: email, email })}>{t("accounts.remove")}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RemoveConfirm({ account, onConfirm, onCancel }: { account: AccountView; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="confirm" role="alertdialog" aria-label={t("accounts.removeLabel", { account: account.label })}>
      <p><strong>{t("accounts.removeQuestion", { account: account.label })}</strong> {t("accounts.removeDetail")}</p>
      <div className="confirm-actions">
        <button type="button" className="danger-btn" onClick={onConfirm}>{t("accounts.remove")}</button>
        <button type="button" className="text-btn" onClick={onCancel}>{t("common.cancel")}</button>
      </div>
    </div>
  );
}

/**
 * Drag the handle past a neighbouring account to swap places; the list reorders live, so the row stays under the
 * pointer. Arrow keys do the same from the keyboard.
 */
function useReorder(rowRef: RefObject<HTMLLIElement | null>, onMove: (delta: number) => void) {
  const [dragging, setDragging] = useState(false);
  const move = useRef(onMove);
  move.current = onMove;

  // Listen on the window: React moves the row in the DOM mid-drag, and the handle would lose the pointer.
  useEffect(() => {
    if (!dragging) return;
    // Siblings when the last move was asked for: until React has reordered the list, don't ask again.
    let pending: { prev: Element | null; next: Element | null } | null = null;
    const midpoint = (el: Element | null) => {
      if (!el?.classList.contains("account-row")) return null;
      const rect = el.getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    const onPointerMove = (event: globalThis.PointerEvent) => {
      const row = rowRef.current;
      if (!row) return;
      const siblings = { prev: row.previousElementSibling, next: row.nextElementSibling };
      if (pending?.prev === siblings.prev && pending?.next === siblings.next) return;
      const above = midpoint(siblings.prev);
      const below = midpoint(siblings.next);
      const delta = above !== null && event.clientY < above ? -1 : below !== null && event.clientY > below ? 1 : 0;
      if (!delta) return;
      pending = siblings;
      move.current(delta);
    };
    const stop = () => setDragging(false);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [dragging, rowRef]);

  return {
    dragging,
    handle: {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        event.preventDefault();
        setDragging(true);
      },
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        move.current(event.key === "ArrowUp" ? -1 : 1);
      },
    },
  };
}

interface AccountRowProps {
  account: AccountView;
  count: number;
  expanded: boolean;
  canRemove: boolean;
  glance: GlanceContext | undefined;
  onForgetSender: (sender: Sender) => void;
  onToggle: () => void;
  onUpdate: (patch: Partial<Account>) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
  onReconnect: () => void;
}

function AccountRow({ account, count, expanded, canRemove, glance, onForgetSender, onToggle, onUpdate, onMove, onRemove, onReconnect }: AccountRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [label, setLabel] = useState(account.label);
  const [confirming, setConfirming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const reorder = useReorder(rowRef, onMove);
  // The editor stays mounted so it can animate closed; closing still drops a pending removal.
  useEffect(() => {
    if (expanded) return;
    setConfirming(false);
    setMenuOpen(false);
  }, [expanded]);
  const commit = () => {
    const next = label.trim();
    if (!next) setLabel(account.label);
    else if (next !== account.label) onUpdate({ label: next });
  };
  const signedOut = account.status === "reconnect";
  const hasMenu = signedOut || canRemove;

  return (
    <li ref={rowRef} className={"account-row" + (expanded ? " is-open" : "") + (reorder.dragging ? " is-dragging" : "")}>
      <button type="button" className="account-summary" aria-expanded={expanded} onClick={onToggle}>
        <Avatar account={account} />
        <span className="account-names">
          <span className="account-name">{account.label}</span>
          <span className="setting-detail">{account.email || t("accounts.profile")}</span>
        </span>
        {signedOut ? (
          <span className="warn"><WarningCircle size={14} weight="fill" /> {t("accounts.signedOut")}</span>
        ) : (
          <span className="account-meta">{t("tabs.unread", { count: account.unread, n: fullCount(i18n, account.unread) })}</span>
        )}
        <CaretDown size={13} className="caret" />
      </button>

      <div className="account-edit-wrap" inert={!expanded}>
        <div className="account-edit-clip">
          <div className="account-edit">
            <section className="account-section">
              <h4 className="account-section-title">{t("settings.appearance")}</h4>
              <div className="account-ident">
                <input className="account-name-input" aria-label={t("accounts.name")} value={label} maxLength={24}
                  onChange={(e) => setLabel(e.target.value)} onBlur={commit}
                  onKeyDown={(e) => e.key === "Enter" && !isComposing(e) && e.currentTarget.blur()} />
                <div className="swatches" role="radiogroup" aria-label={t("accounts.color")}>
                  {ACCOUNT_COLORS.map((color) => (
                    <button key={color} type="button" role="radio" aria-checked={account.color === color}
                      aria-label={t(`color.${color}`)} title={t(`color.${color}`)}
                      className="swatch-pick" data-color={color} onClick={() => onUpdate({ color })}>
                      {account.color === color && <Check size={11} weight="bold" />}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="account-section">
              <h4 className="account-section-title">{t("accounts.preferences")}</h4>
              <Toggle label={t("settings.badge")} detail={t("accounts.badgeDetail")}
                checked={account.badge} onChange={(badge) => onUpdate({ badge })} />
              <Toggle label={t("settings.notifications")} detail={t("accounts.notifyDetail")}
                checked={account.notify} onChange={(notify) => onUpdate({ notify })} />
            </section>

            <AdjustedSenders context={glance} onForget={onForgetSender} />

            <div className="account-section account-foot">
              {confirming ? (
                <RemoveConfirm account={account} onConfirm={onRemove} onCancel={() => setConfirming(false)} />
              ) : (
                <>
                  {count > 1 ? (
                    <button type="button" className="reorder-handle" aria-label={t("accounts.reorderLabel")}
                      title={t("accounts.reorderHint")} {...reorder.handle}>
                      <DotsSixVertical size={16} weight="bold" />
                      <span>{t("accounts.reorder")}</span>
                    </button>
                  ) : <span />}
                  {hasMenu ? (
                    <span className="menu-anchor account-more">
                      <IconButton label={t("accounts.more")} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
                        <DotsThree size={18} weight="bold" />
                      </IconButton>
                      {menuOpen && (
                        <Menu label={t("row.actions", { name: account.label })} up onClose={() => setMenuOpen(false)}>
                          {signedOut && (
                            <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onReconnect(); }}>
                              {t("accounts.signInAgain")}
                            </button>
                          )}
                          {canRemove && (
                            <button type="button" role="menuitem" className="menu-danger" onClick={() => { setMenuOpen(false); setConfirming(true); }}>
                              {t("accounts.removeAccount")}
                            </button>
                          )}
                        </Menu>
                      )}
                    </span>
                  ) : (
                    <span className="setting-detail">{t("accounts.usesChrome")}</span>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

interface AccountSettingsProps {
  accounts: AccountView[];
  capabilities: Capabilities;
  glance: Record<string, GlanceContext>;
  onForgetSender: (accountId: string, sender: Sender) => void;
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<Account>) => void;
  onMove: (id: string, delta: number) => void;
  onRemove: (id: string) => void;
  onReconnect: (id: string) => void;
}

export function AccountSettings({ accounts, capabilities, glance, onForgetSender, onAdd, onUpdate, onMove, onRemove, onReconnect }: AccountSettingsProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="settings-group">
      <h3 className="settings-title"><Users aria-hidden="true" />{t("tabs.accounts")}</h3>
      <ul className="card">
        {accounts.map((account) => (
          <AccountRow key={account.id} account={account} count={accounts.length} expanded={open === account.id}
            canRemove={account.id !== PRIMARY_ID || capabilities.removePrimary}
            glance={glance[account.id]} onForgetSender={(sender) => onForgetSender(account.id, sender)}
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
            <span className="account-avatar is-add" aria-hidden="true"><Plus size={14} /></span>
            <span className="setting-label">{t("tabs.add")}</span>
          </button>
        </li>
      </ul>
      {accounts.length > 1 && <p className="settings-note">{t("accounts.orderNote")}</p>}
    </section>
  );
}
