import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import { CaretDown, Check, DotsSixVertical, DotsThree, Plus, Users, WarningCircle } from "@phosphor-icons/react";
import { InfoTip } from "./InfoTip.tsx";
import { IconButton, Menu, navigateRadios } from "./ui.tsx";
import { ACCOUNT_COLORS, fullCount } from "../shared/model.ts";
import { PRIMARY_ID } from "../shared/store.ts";
import type { Account, AccountView, Capabilities, GlanceContext, Sender } from "../shared/types.ts";
import { isComposing } from "./hooks.ts";
import { useI18n } from "../i18n/react.tsx";

function Avatar({ account }: { account: AccountView }) {
  const initial = [...(account.label || account.email || "?")][0].toUpperCase();
  return <span className="account-avatar" data-color={account.color} aria-hidden="true"><span className="account-initial">{initial}</span><DotsSixVertical className="account-grip" size={18} weight="bold" /></span>;
}

function Toggle({ label, paused, detail, checked, onChange }: { label: string; paused: boolean; detail: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useI18n();
  return (
    <label className="account-pref" data-paused={paused || undefined} title={detail}>
      <span>{label}</span>
      {paused && <span className="account-paused">{t("accounts.offGlobally")}</span>}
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
    <div className="confirm" role="alertdialog" onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCancel();
      }
    }} aria-label={t("accounts.removeLabel", { account: account.label })}>
      <p><strong>{t("accounts.removeQuestion", { account: account.label })}</strong> {t("accounts.removeDetail")}</p>
      <div className="confirm-actions">
        <button type="button" className="danger-btn" onClick={onConfirm}>{t("accounts.remove")}</button>
        <button type="button" className="text-btn" autoFocus onClick={onCancel}>{t("common.cancel")}</button>
      </div>
    </div>
  );
}

/**
 * Drag the account header past a neighbouring account to swap places; the list reorders live, so the row stays under the
 * pointer. Arrow keys do the same from the keyboard.
 */
function useReorder(rowRef: RefObject<HTMLLIElement | null>, onMove: (delta: number) => void, enabled: boolean) {
  const [dragging, setDragging] = useState(false);
  const [pointer, setPointer] = useState<{ id: number; y: number } | null>(null);
  const didDrag = useRef(false);
  const move = useRef(onMove);
  move.current = onMove;

  // Listen on the window: React moves the row in the DOM mid-drag, and the handle would lose the pointer.
  useEffect(() => {
    if (!pointer) return;
    // Siblings when the last move was asked for: until React has reordered the list, don't ask again.
    let pending: { prev: Element | null; next: Element | null } | null = null;
    const midpoint = (el: Element | null) => {
      if (!el?.classList.contains("account-row")) return null;
      const rect = el.getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    const onPointerMove = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointer.id) return;
      if (!didDrag.current) {
        if (Math.abs(event.clientY - pointer.y) < 5) return;
        didDrag.current = true;
        setDragging(true);
      }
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
    const stop = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointer.id) return;
      setPointer(null);
      setDragging(false);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [pointer, rowRef]);

  return {
    dragging,
    didDrag,
    handle: {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (!enabled || !event.isPrimary || event.button !== 0) return;
        didDrag.current = false;
        setPointer({ id: event.pointerId, y: event.clientY });
      },
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (!enabled || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
        event.preventDefault();
        move.current(event.key === "ArrowUp" ? -1 : 1);
      },
    },
  };
}

interface AccountRowProps {
  account: AccountView;
  count: number;
  badgeOff: boolean;
  notifyOff: boolean;
  expanded: boolean;
  confirming: boolean;
  onConfirming: (show: boolean) => void;
  canRemove: boolean;
  glance: GlanceContext | undefined;
  onForgetSender: (sender: Sender) => void;
  onToggle: () => void;
  onUpdate: (patch: Partial<Account>) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
  onReconnect: () => void;
}

function AccountRow({ account, count, badgeOff, notifyOff, expanded, confirming, onConfirming, canRemove, glance, onForgetSender, onToggle, onUpdate, onMove, onRemove, onReconnect }: AccountRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [label, setLabel] = useState(account.label);
  const [menuOpen, setMenuOpen] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const reorder = useReorder(rowRef, onMove, count > 1);
  useEffect(() => {
    if (expanded) return;
    setMenuOpen(false);
  }, [expanded]);
  const commit = () => {
    const next = label.trim();
    if (!next) setLabel(account.label);
    else if (next !== account.label) onUpdate({ label: next });
  };
  const signedOut = account.status === "reconnect";
  const hasMenu = signedOut || canRemove;
  const unreadCount = fullCount(i18n, account.unread);
  const unreadLabel = t("tabs.unread", { count: account.unread, n: unreadCount });

  return (
    <li ref={rowRef} data-color={account.color} className={"account-row" + (expanded ? " is-open" : "") + (reorder.dragging ? " is-dragging" : "")}>
      <div className="account-header">
        <button type="button" className="account-summary" aria-expanded={expanded}
          aria-description={count > 1 ? t("accounts.reorderLabel") : undefined}
          data-reorderable={count > 1 || undefined} {...reorder.handle}
          onClick={(event) => { if (!event.detail || !reorder.didDrag.current) onToggle(); }}>
          <Avatar account={account} />
          <span className="account-names">
            <span className="account-name" title={account.label}>{account.label}</span>
            <span className="setting-detail" title={account.email}>{account.email || t("accounts.profile")}</span>
          </span>
          {signedOut ? (
            <span className="warn"><WarningCircle size={14} weight="fill" /> {t("accounts.signedOut")}</span>
          ) : (
            <span className="account-count" title={unreadLabel}>
              <span aria-hidden="true">{unreadCount}</span>
              <span className="account-count-description">{unreadLabel}</span>
            </span>
          )}
          <CaretDown size={13} className="caret" />
        </button>
        {hasMenu && (
        <span className="menu-anchor account-more">
          <IconButton label={t("row.actions", { name: account.label })} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => { onConfirming(false); setMenuOpen(!menuOpen); }}>
            <DotsThree size={18} weight="bold" />
          </IconButton>
          {menuOpen && (
            <Menu label={t("row.actions", { name: account.label })} onClose={() => setMenuOpen(false)}>
              {signedOut && (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onReconnect(); }}>
                  {t("accounts.signInAgain")}
                </button>
              )}
              {canRemove && (
                <button type="button" role="menuitem" className="menu-danger" onClick={() => { setMenuOpen(false); onConfirming(true); }}>
                  {t("accounts.removeAccount")}
                </button>
              )}
            </Menu>
          )}
        </span>
        )}
      </div>
      {confirming && <RemoveConfirm account={account} onConfirm={onRemove} onCancel={() => {
        onConfirming(false);
        rowRef.current?.querySelector<HTMLButtonElement>(".account-more button")?.focus();
      }} />}

      <div className="account-edit-wrap" inert={!expanded}>
        <div className="account-edit-clip">
          <div className="account-edit">
            <section className="account-section">
              <h4 className="account-section-title">{t("settings.appearance")}</h4>
              <label className="account-field-row">
                <span>{t("accounts.name")}</span>
                <input className="account-name-input" value={label} maxLength={24}
                  onChange={(e) => setLabel(e.target.value)} onBlur={commit}
                  onKeyDown={(e) => e.key === "Enter" && !isComposing(e) && e.currentTarget.blur()} />
              </label>
              <div className="account-field-row">
                <span>{t("accounts.color")}</span>
                <div className="swatches" role="radiogroup" onKeyDown={navigateRadios} aria-label={t("accounts.color")}>
                  {ACCOUNT_COLORS.map((color) => (
                    <button key={color} type="button" role="radio" tabIndex={account.color === color ? 0 : -1} aria-checked={account.color === color}
                      aria-label={t(`color.${color}`)} title={t(`color.${color}`)}
                      className="swatch-pick" data-color={color} onClick={() => onUpdate({ color })}>
                      {account.color === color && <Check size={11} weight="bold" />}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="account-section account-preferences">
              <h4 className="account-section-title">{t("accounts.preferences")}</h4>
              <Toggle label={t("accounts.includeBadge")} paused={badgeOff} detail={t("accounts.badgeDetail")}
                checked={account.badge} onChange={(badge) => onUpdate({ badge })} />
              <Toggle label={t("accounts.includeNotify")} paused={notifyOff} detail={t("accounts.notifyDetail")}
                checked={account.notify} onChange={(notify) => onUpdate({ notify })} />
            </section>

            <AdjustedSenders context={glance} onForget={onForgetSender} />

            {!hasMenu && <p className="setting-detail">{t("accounts.usesChrome")}</p>}
          </div>
        </div>
      </div>
    </li>
  );
}

interface AccountSettingsProps {
  badgeOff: boolean;
  notifyOff: boolean;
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

export function AccountSettings({ accounts, badgeOff, notifyOff, capabilities, glance, onForgetSender, onAdd, onUpdate, onMove, onRemove, onReconnect }: AccountSettingsProps) {
  const { t } = useI18n();
  const [removing, setRemoving] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="settings-group">
      <div className="settings-heading">
        <h3 className="settings-title"><Users aria-hidden="true" />{t("tabs.accounts")}</h3>
        {accounts.length > 1 && <InfoTip label={t("accounts.reorder")} text={t("accounts.orderNote")} />}
      </div>
      <ul className="card account-list">
        {accounts.map((account) => (
          <AccountRow key={account.id} account={account} badgeOff={badgeOff} notifyOff={notifyOff} count={accounts.length} expanded={open === account.id}
            confirming={removing === account.id} onConfirming={(show) => setRemoving(show ? account.id : null)}
            canRemove={account.id !== PRIMARY_ID || capabilities.removePrimary}
            glance={glance[account.id]} onForgetSender={(sender) => onForgetSender(account.id, sender)}
            onToggle={() => { setRemoving(null); setOpen(open === account.id ? null : account.id); }}
            onUpdate={(patch) => onUpdate(account.id, patch)}
            onMove={(delta) => onMove(account.id, delta)}
            onRemove={() => {
              setRemoving(null);
              setOpen(null);
              onRemove(account.id);
            }}
            onReconnect={() => onReconnect(account.id)} />
        ))}
      </ul>
      <button type="button" className="account-add" onClick={onAdd}>
        <Plus size={14} aria-hidden="true" />{t("tabs.add")}
      </button>
    </section>
  );
}
