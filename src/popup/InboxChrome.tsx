import { Plus, Question, WarningCircle, WifiSlash } from "@phosphor-icons/react";
import { IconButton, Kbd, Swatch } from "./ui.tsx";
import { compactCount, fullCount } from "../shared/model.ts";
import { relativeTime, shortTime } from "../shared/time.ts";
import type { AccountView, ListMode, Toast } from "../shared/types.ts";
import type { AssistNotice } from "../ai/useAssist.ts";
import { tRich, useI18n } from "../i18n/react.tsx";
import type { I18n } from "../i18n/index.ts";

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
  const i18n = useI18n();
  const { t } = i18n;
  if (accounts.length < 2) return <div className="tabs-rule" />;
  return (
    <nav className="tabs" aria-label={t("tabs.accounts")}>
      <div className="tabs-track" role="tablist">
        <button type="button" role="tab" aria-selected={filter === "all"} className="tab" onClick={() => onFilter("all")}
          title={loading ? undefined : t("tabs.unread", { count: total, n: fullCount(i18n, total) })}>
          {t("tabs.all")} {!loading && total > 0 && <span className="tab-count">{compactCount(i18n, total)}</span>}
        </button>
        {accounts.map((account) => (
          <button key={account.id} type="button" role="tab" aria-selected={filter === account.id} className="tab" onClick={() => onFilter(account.id)}
            title={loading || account.status === "reconnect" ? undefined
              : t("tabs.unreadIn", { count: account.unread, n: fullCount(i18n, account.unread), account: account.label })}>
            <Swatch color={account.color} />
            {account.label}
            {account.status === "reconnect" ? (
              <WarningCircle size={13} weight="fill" className="tab-warn" aria-label={t("tabs.needsSignin")} />
            ) : (
              !loading && account.unread > 0 && <span className="tab-count">{compactCount(i18n, account.unread)}</span>
            )}
          </button>
        ))}
        <IconButton label={t("tabs.add")} className="tab-add" onClick={onAdd}><Plus size={13} /></IconButton>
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
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <>
      {offline && (
        <div className="banner">
          <WifiSlash size={15} />
          <p>{t("banner.offline", { time: shortTime(i18n, lastChecked) })}</p>
          <button type="button" className="text-btn" disabled={refreshing} onClick={onRetry}>{t(refreshing ? "banner.trying" : "banner.tryAgain")}</button>
        </div>
      )}
      {error && (
        <div className="banner banner-error" role="alert">
          <WarningCircle size={15} />
          <p>{error}</p>
          <button type="button" className="text-btn" disabled={refreshing} onClick={onRetry}>{t("banner.retry")}</button>
        </div>
      )}
      {reconnect.map((account) => (
        <div key={account.id} className="banner banner-warn">
          <Swatch color={account.color} />
          <p>{t("banner.signedOut", { account: account.label })}</p>
          <button type="button" className="text-btn" onClick={() => onReconnect(account.id)}>{t("banner.signIn")}</button>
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
  const i18n = useI18n();
  const { t } = i18n;
  if (mode === "starred") {
    return (
      <div className="empty">
        <h2>{account ? t("empty.starredIn", { account: account.label }) : t("empty.starred")}</h2>
        <p>{tRich(i18n, "empty.starredHint", { key: <Kbd>*</Kbd> })}</p>
      </div>
    );
  }
  return (
    <div className="empty">
      <h2>{account ? t("empty.peopleIn", { account: account.label }) : t("empty.people")}</h2>
      <p>{t(inboxCount ? "empty.peopleHint" : "empty.nothing")}</p>
      {inboxCount > 0 && (
        <div className="empty-links">
          <button type="button" className="tab" onClick={() => onMode("inbox")}>
            {t("empty.showInbox")} <span className="tab-count">{compactCount(i18n, inboxCount)}</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function NoMatches({ query, searching }: { query: string; searching: boolean }) {
  const { t } = useI18n();
  return (
    <div className="empty">
      <h2>{t("empty.noMatches", { query })}</h2>
      <p>{t(searching ? "empty.searching" : "empty.noMatchesHint")}</p>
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
  const i18n = useI18n();
  const { t } = i18n;
  const elsewhere = accounts.filter((a) => a.id !== account?.id && a.unread > 0);
  return (
    <div className="empty">
      <h2>{account ? t("empty.caughtUpIn", { account: account.label }) : t("empty.caughtUp")}</h2>
      <p>{t("empty.checkedAt", { time: shortTime(i18n, lastChecked) })}</p>
      {account && elsewhere.length > 0 && (
        <div className="empty-links">
          {elsewhere.map((other) => (
            <button key={other.id} type="button" className="tab" onClick={() => onFilter(other.id)}>
              <Swatch color={other.color} /> {other.label} <span className="tab-count">{compactCount(i18n, other.unread)}</span>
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
  feedbackOnly?: boolean;
  toast: Toast | null;
  /** Assist progress and errors; an Undo toast takes precedence. */
  notice: AssistNotice | null;
  status: string;
  gmailHref: string;
  onUndo: () => void;
  onShortcuts: () => void;
}

/** The footer doubles as the status line: last check, confirmations and Undo all appear here. */
export function StatusBar({ toast, notice, feedbackOnly, status, gmailHref, onUndo, onShortcuts }: StatusBarProps) {
  const { t } = useI18n();
  if (feedbackOnly && !toast && !notice) return null;
  return (
    <footer className="status" role="status" aria-live="polite">
      {toast ? (
        <p className="status-text is-toast" key={toast.key}>
          <span title={toast.label}>{toast.label}</span>
          {!toast.info && (
            <button type="button" className="text-btn" onClick={onUndo}>{t("action.undo")} <Kbd>U</Kbd></button>
          )}
        </p>
      ) : notice ? (
        <p className="status-text is-toast" key={"n" + notice.key}><span title={notice.text}>{notice.text}</span></p>
      ) : (
        <p className="status-text">{status}</p>
      )}
      {!feedbackOnly && <>
      <a href={gmailHref} target="_blank" rel="noreferrer" className="status-link">{t("status.openGmail")}</a>
      <IconButton label={t("shortcuts.title")} shortcut="?" className="status-btn" onClick={onShortcuts}><Question size={15} /></IconButton>
      </>}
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

export function statusText(i18n: I18n, { loading, refreshing, offline, lastChecked, now }: StatusInput): string {
  if (loading) return i18n.t("status.loading");
  if (refreshing) return i18n.t("status.refreshing");
  if (offline) return i18n.t("status.offline");
  return i18n.t("status.checked", { time: relativeTime(i18n, lastChecked, now) });
}
