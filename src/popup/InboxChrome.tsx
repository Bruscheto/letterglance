import { ArrowClockwise, GearSix, Plus, Question, WarningCircle, WifiSlash } from "@phosphor-icons/react";
import { IconButton, Kbd, Swatch } from "./ui.tsx";
import { compactCount, fullCount } from "../shared/model.ts";
import { relativeTime, shortTime } from "../shared/time.ts";
import type { AccountView, Toast } from "../shared/types.ts";

const MIN_SEGMENT_PX = 6;

interface HeaderProps {
  total: number;
  refreshing: boolean;
  loading: boolean;
  onRefresh: () => void;
  onSettings: () => void;
}

export function Header({ total, refreshing, loading, onRefresh, onSettings }: HeaderProps) {
  return (
    <header className="head">
      <h1 className="head-title">
        Inbox {!loading && total > 0 && <span className="head-count">{fullCount(total)}</span>}
      </h1>
      <div className="head-actions">
        <IconButton label="Check for new mail" className={refreshing ? "is-spinning" : ""} disabled={refreshing || loading} onClick={onRefresh}>
          <ArrowClockwise size={16} />
        </IconButton>
        <IconButton label="Settings" onClick={onSettings}><GearSix size={16} /></IconButton>
      </div>
    </header>
  );
}

// The sorting bar shows how unread mail splits across accounts; it doubles as the filter indicator.
function SortingBar({ accounts, filter }: { accounts: AccountView[]; filter: string }) {
  const total = accounts.reduce((sum, a) => sum + a.unread, 0);
  return (
    <div className={total ? "sorting-bar" : "sorting-bar is-empty"} aria-hidden="true">
      {accounts.map((account) => (
        <span key={account.id} data-color={account.color}
          className={filter === "all" || filter === account.id ? "is-on" : ""}
          style={{ flexGrow: total ? account.unread : 1, minWidth: account.unread ? MIN_SEGMENT_PX : 0 }} />
      ))}
    </div>
  );
}

interface AccountTabsProps {
  accounts: AccountView[];
  filter: string;
  total: number;
  loading: boolean;
  onFilter: (id: string) => void;
  onAdd: () => void;
}

export function AccountTabs({ accounts, filter, total, loading, onFilter, onAdd }: AccountTabsProps) {
  if (accounts.length < 2) return <div className="tabs-rule" />;
  return (
    <nav className="tabs" aria-label="Accounts">
      <div className="tabs-track" role="tablist">
        <button type="button" role="tab" aria-selected={filter === "all"} className="tab" onClick={() => onFilter("all")}
          title={loading ? undefined : `${fullCount(total)} unread`}>
          All {!loading && total > 0 && <span className="tab-count">{compactCount(total)}</span>}
        </button>
        {accounts.map((account) => (
          <button key={account.id} type="button" role="tab" aria-selected={filter === account.id} className="tab" onClick={() => onFilter(account.id)}
            title={loading || account.status === "reconnect" ? undefined : `${fullCount(account.unread)} unread in ${account.label}`}>
            <Swatch color={account.color} />
            {account.label}
            {account.status === "reconnect" ? (
              <WarningCircle size={13} weight="fill" className="tab-warn" aria-label="Needs sign-in" />
            ) : (
              !loading && account.unread > 0 && <span className="tab-count">{compactCount(account.unread)}</span>
            )}
          </button>
        ))}
        <IconButton label="Add Gmail account" className="tab-add" onClick={onAdd}><Plus size={13} /></IconButton>
      </div>
      <SortingBar accounts={accounts} filter={filter} />
    </nav>
  );
}

interface BannersProps {
  offline: boolean;
  lastChecked: number;
  error: string | null;
  reconnect: AccountView[];
  refreshing: boolean;
  onRetry: () => void;
  onReconnect: (id: string) => void;
}

export function Banners({ offline, lastChecked, error, reconnect, refreshing, onRetry, onReconnect }: BannersProps) {
  return (
    <>
      {offline && (
        <div className="banner">
          <WifiSlash size={15} />
          <p>You're offline. Showing mail from {shortTime(lastChecked)}.</p>
          <button type="button" className="text-btn" disabled={refreshing} onClick={onRetry}>{refreshing ? "Trying…" : "Try again"}</button>
        </div>
      )}
      {error && (
        <div className="banner banner-error" role="alert">
          <WarningCircle size={15} />
          <p>{error}</p>
          <button type="button" className="text-btn" disabled={refreshing} onClick={onRetry}>Retry</button>
        </div>
      )}
      {reconnect.map((account) => (
        <div key={account.id} className="banner banner-warn">
          <Swatch color={account.color} />
          <p>{account.label} is signed out, so its mail may be out of date.</p>
          <button type="button" className="text-btn" onClick={() => onReconnect(account.id)}>Sign in</button>
        </div>
      ))}
    </>
  );
}

interface CaughtUpProps {
  account: AccountView | undefined;
  accounts: AccountView[];
  lastChecked: number;
  onFilter: (id: string) => void;
}

export function CaughtUp({ account, accounts, lastChecked, onFilter }: CaughtUpProps) {
  const elsewhere = accounts.filter((a) => a.id !== account?.id && a.unread > 0);
  return (
    <div className="empty">
      <h2>{account ? `No unread mail in ${account.label}` : "No unread mail"}</h2>
      <p>Checked at {shortTime(lastChecked)}. New mail shows up here and on the toolbar icon.</p>
      {account && elsewhere.length > 0 && (
        <div className="empty-links">
          {elsewhere.map((other) => (
            <button key={other.id} type="button" className="tab" onClick={() => onFilter(other.id)}>
              <Swatch color={other.color} /> {other.label} <span className="tab-count">{compactCount(other.unread)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

export function Skeleton() {
  return (
    <ul className="rows skeleton" aria-hidden="true">
      {SKELETON_ROWS.map((i) => (
        <li key={i} className="row">
          <span className="row-main">
            <span className="row-text">
              <span className="sk" style={{ width: 90 + (i % 3) * 26 }} />
              <span className="sk" style={{ width: 210 - (i % 2) * 44 }} />
              <span className="sk sk-faint" style={{ width: 280 - (i % 3) * 36 }} />
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

interface StatusBarProps {
  toast: Toast | null;
  status: string;
  gmailHref: string;
  onUndo: () => void;
  onShortcuts: () => void;
}

/** The footer doubles as the status line: last check, confirmations and Undo all appear here. */
export function StatusBar({ toast, status, gmailHref, onUndo, onShortcuts }: StatusBarProps) {
  return (
    <footer className="status" role="status" aria-live="polite">
      {toast ? (
        <p className="status-text is-toast" key={toast.key}>
          <span>{toast.label}</span>
          {!toast.info && (
            <button type="button" className="text-btn" onClick={onUndo}>Undo <Kbd>U</Kbd></button>
          )}
        </p>
      ) : (
        <p className="status-text">{status}</p>
      )}
      <a href={gmailHref} target="_blank" rel="noreferrer" className="status-link">Open Gmail</a>
      <IconButton label="Keyboard shortcuts" shortcut="?" className="status-btn" onClick={onShortcuts}><Question size={15} /></IconButton>
      {toast && !toast.info && <span className="status-timer" key={"t" + toast.key} />}
    </footer>
  );
}

interface StatusInput {
  loading: boolean;
  refreshing: boolean;
  offline: boolean;
  lastChecked: number;
  now: number;
}

export function statusText({ loading, refreshing, offline, lastChecked, now }: StatusInput): string {
  if (loading) return "Checking your inbox…";
  if (refreshing) return "Checking for new mail…";
  if (offline) return "Offline";
  return `Checked ${relativeTime(lastChecked, now)}`;
}
