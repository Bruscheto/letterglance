import { Plus, Question, WarningCircle, WifiSlash } from "@phosphor-icons/react";
import { IconButton, Kbd, Swatch } from "./ui.tsx";
import { compactCount, fullCount } from "../shared/model.ts";
import { relativeTime, shortTime } from "../shared/time.ts";
import type { AccountView, ListMode, Toast } from "../shared/types.ts";
import type { AssistNotice } from "../ai/useAssist.ts";

const MIN_SEGMENT_PX = 6;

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

interface EmptyListProps {
  mode: ListMode;
  account: AccountView | undefined;
  /** Unread in the Inbox for this account filter, for the People list's way back. */
  inboxCount: number;
  onMode: (mode: ListMode) => void;
}

/** People and Starred when they have nothing to show. */
export function EmptyList({ mode, account, inboxCount, onMode }: EmptyListProps) {
  const where = account ? ` in ${account.label}` : "";
  if (mode === "starred") {
    return (
      <div className="empty">
        <h2>No starred mail{where}</h2>
        <p>Star a message with <Kbd>*</Kbd> or the star in its view to keep it here, read or not.</p>
      </div>
    );
  }
  return (
    <div className="empty">
      <h2>No unread mail from people{where}</h2>
      <p>{inboxCount ? "Newsletters, receipts and other automated mail are still in Inbox." : "Nothing unread at all."}</p>
      {inboxCount > 0 && (
        <div className="empty-links">
          <button type="button" className="tab" onClick={() => onMode("inbox")}>Show Inbox <span className="tab-count">{compactCount(inboxCount)}</span></button>
        </div>
      )}
    </div>
  );
}

export function NoMatches({ query, searching }: { query: string; searching: boolean }) {
  return (
    <div className="empty">
      <h2>No matches for “{query}”</h2>
      <p>{searching ? "Searching all of Gmail…" : "Nothing in this list or in Gmail matches. Try fewer or different words."}</p>
    </div>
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
  /** Assist progress and errors; an Undo toast takes precedence. */
  notice: AssistNotice | null;
  status: string;
  gmailHref: string;
  onUndo: () => void;
  onShortcuts: () => void;
}

/** The footer doubles as the status line: last check, confirmations and Undo all appear here. */
export function StatusBar({ toast, notice, status, gmailHref, onUndo, onShortcuts }: StatusBarProps) {
  return (
    <footer className="status" role="status" aria-live="polite">
      {toast ? (
        <p className="status-text is-toast" key={toast.key}>
          <span>{toast.label}</span>
          {!toast.info && (
            <button type="button" className="text-btn" onClick={onUndo}>Undo <Kbd>U</Kbd></button>
          )}
        </p>
      ) : notice ? (
        <p className="status-text is-toast" key={"n" + notice.key}><span>{notice.text}</span></p>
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
