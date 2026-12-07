import { ArrowClockwise, GearSix, Plus, Question, WarningCircle, WifiSlash } from "@phosphor-icons/react";
import { IconButton, Kbd, Swatch } from "./ui.jsx";
import { relativeTime, shortTime } from "./time.js";

export function Header({ total, refreshing, loading, onRefresh, onSettings }) {
  return (
    <header className="head">
      <h1 className="head-title">
        Inbox {!loading && <span className="head-count">{total}</span>}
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
function SortingBar({ accounts, filter }) {
  const total = accounts.reduce((sum, a) => sum + a.unread, 0);
  return (
    <div className="sorting-bar" aria-hidden="true">
      {accounts.map((account) => (
        <span key={account.id} data-color={account.color}
          className={filter === "all" || filter === account.id ? "is-on" : ""}
          style={{ flexGrow: total ? account.unread : 1, minWidth: account.unread ? 6 : 0 }} />
      ))}
    </div>
  );
}

export function AccountTabs({ accounts, filter, total, loading, onFilter, onAdd }) {
  if (accounts.length < 2) return <div className="tabs-rule" />;
  return (
    <nav className="tabs" aria-label="Accounts">
      <div className="tabs-track" role="tablist">
        <button type="button" role="tab" aria-selected={filter === "all"} className="tab" onClick={() => onFilter("all")}>
          All {!loading && <span className="tab-count">{total}</span>}
        </button>
        {accounts.map((account) => (
          <button key={account.id} type="button" role="tab" aria-selected={filter === account.id} className="tab" onClick={() => onFilter(account.id)}>
            <Swatch color={account.color} />
            {account.label}
            {account.status === "reconnect" ? (
              <WarningCircle size={13} weight="fill" className="tab-warn" aria-label="Needs sign-in" />
            ) : (
              !loading && <span className="tab-count">{account.unread}</span>
            )}
          </button>
        ))}
        <IconButton label="Add Gmail account" className="tab-add" onClick={onAdd}><Plus size={13} /></IconButton>
      </div>
      <SortingBar accounts={accounts} filter={filter} />
    </nav>
  );
}

export function Banners({ offline, lastChecked, error, reconnect, refreshing, onRetry, onReconnect }) {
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

export function CaughtUp({ account, accounts, lastChecked, onFilter }) {
  const elsewhere = accounts.filter((a) => a.id !== account?.id && a.unread > 0);
  return (
    <div className="empty">
      <h2>{account ? `No unread mail in ${account.label}` : "No unread mail"}</h2>
      <p>Checked at {shortTime(lastChecked)}. New mail shows up here and on the toolbar icon.</p>
      {account && elsewhere.length > 0 && (
        <div className="empty-links">
          {elsewhere.map((other) => (
            <button key={other.id} type="button" className="tab" onClick={() => onFilter(other.id)}>
              <Swatch color={other.color} /> {other.label} <span className="tab-count">{other.unread}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Skeleton() {
  return (
    <ul className="rows skeleton" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((i) => (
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

export function StatusBar({ toast, status, gmailHref, onUndo, onShortcuts }) {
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

export function statusText({ loading, refreshing, offline, lastChecked, now }) {
  if (loading) return "Checking your inbox…";
  if (refreshing) return "Checking for new mail…";
  if (offline) return "Offline";
  return `Checked ${relativeTime(lastChecked, now)}`;
}
