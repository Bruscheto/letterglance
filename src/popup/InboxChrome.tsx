import { ArrowUp, Keyboard, WarningCircle, WifiSlash, X } from "@phosphor-icons/react";
import { IconButton, Kbd, Swatch } from "./ui.tsx";
import { useQuickChange } from "./hooks.ts";
import { compactCount, gmailUrl } from "../shared/model.ts";
import { relativeTime, shortTime } from "../shared/time.ts";
import type { AccountView, ActionFailure, ListMode, Toast, UnsentNotice } from "../shared/types.ts";
import type { AssistNotice } from "../ai/useAssist.ts";
import { tRich, useI18n } from "../i18n/react.tsx";
import type { I18n } from "../i18n/index.ts";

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

/** Above the footer in every view, because mail is also archived, deleted and answered from the message itself. */
export function FailureNote({ failure }: { failure: ActionFailure }) {
  const { t } = useI18n();
  return (
    <div className="banner banner-error failure" role="alert" key={failure.key}>
      <WarningCircle size={15} />
      <p>{failure.text}</p>
      {failure.retry && <button type="button" className="text-btn" onClick={failure.retry}>{t("banner.retry")}</button>}
      <IconButton label={t("failed.dismiss")} onClick={failure.dismiss}><X size={13} /></IconButton>
    </div>
  );
}

/** After a restart: a reply was still waiting when Chrome closed. Opening the drafts counts as having seen it. */
export function UnsentNote({ notice, account }: { notice: UnsentNotice; account: AccountView }) {
  const { t } = useI18n();
  return (
    <div className="banner banner-warn failure" role="alert">
      <WarningCircle size={15} />
      <p>{t("unsent.note", { count: notice.count, account: account.label })}</p>
      <a className="text-btn" href={gmailUrl(account, null, "drafts")} target="_blank" rel="noreferrer" onClick={notice.dismiss}>{t("unsent.open")}</a>
      <IconButton label={t("failed.dismiss")} onClick={notice.dismiss}><X size={13} /></IconButton>
    </div>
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
  newCount: number;
  onLatest: () => void;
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
export function StatusBar({ newCount, onLatest, toast, notice, feedbackOnly, status, gmailHref, onUndo, onShortcuts }: StatusBarProps) {
  const { t } = useI18n();
  const quick = useQuickChange(toast?.key);
  if (feedbackOnly && !toast && !notice) return null;
  return (
    <footer className="status" role="status" aria-live="polite">
      {newCount > 0 && (!toast || toast.info) && !notice ? (
        <button className="new-pill" type="button" onClick={onLatest}>
          <ArrowUp size={13} weight="bold" />{t("status.newMessages", { count: newCount })}
        </button>
      ) : toast ? (
        <p className={"status-text is-toast" + (quick ? " is-quick" : "")} key={toast.key}>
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
      <IconButton label={t("shortcuts.title")} shortcut="?" className="status-btn" onClick={onShortcuts}><Keyboard size={17} /></IconButton>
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
