import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Archive, CaretDown, Check, Clock, DotsThree, Paperclip, Plus, Star, X } from "@phosphor-icons/react";
import { IconButton, Kbd, Menu, SnoozeMenu, Swatch } from "./ui.tsx";
import { isUnread } from "./useInboxNavigation.ts";
import type { GlanceSplit, RowAction } from "./useInboxNavigation.ts";
import { firstName, othersText, reasonText, verdictText } from "../shared/glance.ts";
import { groupLabel, groupOf, shortTime } from "../shared/time.ts";
import type { Group } from "../shared/time.ts";
import type { AccountView, Capabilities, Message, SenderMark } from "../shared/types.ts";
import { tRich, useI18n } from "../i18n/react.tsx";

const LEAVE_MS = 180;
const STICKY_LABEL = 36;
/** Start loading older mail a full screen before the end of the list, so it is usually in before the user gets there. */
const LOAD_AHEAD = "0px 0px 100% 0px";

// scrollIntoView would also scroll the host page, so only move the list's own scroller.
function revealInList(element: HTMLElement | null) {
  const scroller = element?.closest(".scroll");
  if (!element || !scroller) return;
  const row = element.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  if (row.top < box.top + STICKY_LABEL) scroller.scrollTop -= box.top + STICKY_LABEL - row.top;
  else if (row.bottom > box.bottom) scroller.scrollTop += row.bottom - box.bottom;
}

function groupMessages(messages: Message[], now: number): { group: Group; items: Message[] }[] {
  const groups: { group: Group; items: Message[] }[] = [];
  for (const message of messages) {
    const group = groupOf(message.receivedAt, now);
    const last = groups.at(-1);
    if (last?.group === group) last.items.push(message);
    else groups.push({ group, items: [message] });
  }
  return groups;
}

type OnAct = (kind: RowAction, id: string, until?: number) => void;
type OnMark = (message: Message, mark: SenderMark) => void;

/** Glance extras for one row: why it needs the user, what it asks, and the sender choice its menu offers. */
interface RowGlance {
  reason?: string;
  ask?: string;
  mark: SenderMark;
  onMark: OnMark;
}

function MoreMenu({ message, glance }: { message: Message; glance: RowGlance }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const label = glance.mark === "never" ? t("row.doesntNeedMe") : t("row.alwaysShow", { name: firstName(message.from) });
  return (
    <span className="menu-anchor">
      <IconButton label={t("row.more")} aria-expanded={open} onClick={() => setOpen(!open)}><DotsThree size={15} weight="bold" /></IconButton>
      {open && (
        <Menu label={t("row.actions", { name: message.from.name })} onClose={() => setOpen(false)}>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); glance.onMark(message, glance.mark); }}>{label}</button>
        </Menu>
      )}
    </span>
  );
}

interface MessageRowProps {
  message: Message;
  account: AccountView | undefined;
  showAccount: boolean;
  active: boolean;
  fresh: boolean;
  /** Selection mode is on: a click selects instead of opening. */
  selecting: boolean;
  selected: boolean;
  /** The Starred list: rows offer Remove star and need no star mark. */
  inStarred: boolean;
  now: number;
  capabilities: Capabilities;
  snoozeOpen: boolean;
  removes: (kind: RowAction, message: Message) => boolean;
  onOpen: (message: Message) => void;
  onAct: OnAct;
  onSelect: (id: string) => void;
  onSnoozeMenu: (id: string | null) => void;
  onHover: () => void;
  onLeave: () => void;
  glance?: RowGlance;
}

function MessageRow({ message, account, showAccount, active, fresh, selecting, selected, inStarred, now, capabilities, snoozeOpen, removes,
  onOpen, onAct, onSelect, onSnoozeMenu, onHover, onLeave, glance }: MessageRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const ref = useRef<HTMLLIElement>(null);
  const [leaving, setLeaving] = useState(false);
  const unread = isUnread(message);
  const labelKey = account ? (unread ? "row.labelIn" : "row.labelInRead") : (unread ? "row.label" : "row.labelRead");

  useEffect(() => {
    if (active && !ref.current?.matches(":hover")) revealInList(ref.current);
  }, [active]);

  /** Rows that leave the list slide out first; the rest change in place. */
  function leave(kind: RowAction, until?: number) {
    if (!removes(kind, message)) {
      onAct(kind, message.id, until);
      return;
    }
    setLeaving(true);
    setTimeout(() => onAct(kind, message.id, until), LEAVE_MS);
  }

  function click(event: MouseEvent) {
    const select = unread && (selecting || event.metaKey || event.ctrlKey || event.shiftKey);
    if (select) onSelect(message.id);
    else onOpen(message);
  }

  const triage = unread ? [true, capabilities.archive, capabilities.snooze].filter(Boolean).length : 0;
  const actionCount = triage + (inStarred ? 1 : 0) + (glance ? 1 : 0);
  const classes = ["row", active && "is-active", fresh && "is-fresh", leaving && "is-leaving", snoozeOpen && "has-menu",
    selected && "is-selected", !unread && "is-read", !actionCount && "no-actions"];
  return (
    <li ref={ref} className={classes.filter(Boolean).join(" ")} data-color={showAccount ? account?.color : undefined}
      style={{ "--actions": actionCount } as CSSProperties} onPointerEnter={onHover} onPointerLeave={onLeave}>
      <button type="button" className="row-main" onClick={click} aria-pressed={selecting && unread ? selected : undefined}
        aria-label={t(labelKey, { sender: message.from.name, subject: message.subject, account: account?.label ?? "" })}>
        <span className="row-text">
          <span className="row-top">
            {selecting && unread && <span className="row-check" aria-hidden="true">{selected && <Check size={10} weight="bold" />}</span>}
            {showAccount && account && <Swatch color={account.color} />}
            <span className="sender" title={showAccount ? account?.label : undefined}>{message.from.name}</span>
            {fresh && <span className="new-tag">{t("row.new")}</span>}
            {message.starred && !inStarred && <Star size={11} weight="fill" className="star-mark" aria-label={t("list.starred")} />}
            {message.attachment && <Paperclip size={12} className="clip" aria-label={t("row.attachment")} />}
            <time dateTime={new Date(message.receivedAt).toISOString()}>{shortTime(i18n, message.receivedAt, now)}</time>
          </span>
          <span className="subject">{message.subject}</span>
          <span className={glance?.ask ? "snippet is-ask" : "snippet"}>{glance?.ask ?? message.snippet}</span>
          {glance?.reason && <span className="row-reason">{glance.reason}</span>}
        </span>
      </button>
      {actionCount > 0 && (
        <div className="row-actions">
          {unread && <IconButton label={t("action.markRead")} shortcut="R" onClick={() => leave("read")}><Check size={15} /></IconButton>}
          {unread && capabilities.archive && (
            <IconButton label={t("action.archive")} shortcut="E" onClick={() => leave("archive")}><Archive size={15} /></IconButton>
          )}
          {unread && capabilities.snooze && (
            <IconButton label={t("action.snooze")} shortcut="S" aria-expanded={snoozeOpen} onClick={() => onSnoozeMenu(snoozeOpen ? null : message.id)}>
              <Clock size={15} />
            </IconButton>
          )}
          {inStarred && (
            <IconButton label={t("action.removeStar")} shortcut="*" onClick={() => leave("unstar")}><Star size={15} weight="fill" /></IconButton>
          )}
          {glance && <MoreMenu message={message} glance={glance} />}
        </div>
      )}
      {snoozeOpen && <SnoozeMenu onClose={() => onSnoozeMenu(null)} onPick={(until) => leave("snooze", until)} />}
    </li>
  );
}

interface LoadOlderProps {
  loading: boolean;
  /** Older mail for the current count of rows: a change means the last load added some. */
  count: number;
  onLoad: () => Promise<number>;
}

/** Loads older mail when the end of the list scrolls into view. Stops loading by itself after a load that adds nothing. */
function LoadOlder({ loading, count, onLoad }: LoadOlderProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [auto, setAuto] = useState(true);
  const load = () => onLoad().then((added) => setAuto(added > 0));

  const loadVisible = useEffectEvent((observedCount: number) => {
    // Ignore a queued intersection from the previous page of results.
    if (auto && !loading && observedCount === count) load();
  });
  useEffect(() => {
    const element = ref.current;
    if (!auto || loading || !element) return;
    // Observing again after each load also covers an end that is still in view once the new rows are in.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      loadVisible(count);
    }, { root: element.closest(".scroll"), rootMargin: LOAD_AHEAD });
    observer.observe(element);
    return () => observer.disconnect();
  }, [auto, loading, count]);

  return (
    <div ref={ref} className="load-older" aria-live="polite">
      {loading ? <p className="list-note">{t("list.loadingOlder")}</p>
        : <button type="button" className="text-btn list-end-btn" onClick={load}>{t("list.loadOlder")}</button>}
    </div>
  );
}

/** The glance as the list shows it, with what Assist wrote about each needs-you message. */
interface ListGlance extends GlanceSplit {
  asks: Record<string, string>;
  /** The verdict may still change. */
  checking: boolean;
  onToggleOthers: () => void;
  onMark: OnMark;
}

interface MessageListProps {
  /** The folded row for mail in spam, right under the verdict so it shows without scrolling. */
  spam?: ReactNode;
  /** With a glance, only the mail that can wait: needs-you mail comes from `glance`. */
  messages: Message[];
  glance: ListGlance | null;
  /** Search matches from all of Gmail that the list above doesn't hold. */
  remote: Message[];
  searching: boolean;
  selected: string[];
  inStarred: boolean;
  removes: (kind: RowAction, message: Message) => boolean;
  onToggleSelect: (id: string) => void;
  accountById: Record<string, AccountView | undefined>;
  filter: string;
  cursorId: string | null;
  snoozeFor: string | null;
  freshIds: string[];
  now: number;
  capabilities: Capabilities;
  showHint: boolean;
  singleAccount: boolean;
  canLoadMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => Promise<number>;
  onOpen: (message: Message) => void;
  onAct: OnAct;
  onSnoozeMenu: (id: string | null) => void;
  onCursor: (id: string | null) => void;
  onSeen: (id: string) => void;
  onDismissHint: () => void;
  onAddAccount: () => void;
}

export function MessageList({ messages, spam, glance, remote, searching, selected, inStarred, removes, onToggleSelect, accountById, filter, cursorId, snoozeFor,
  freshIds, now, capabilities, showHint, singleAccount, canLoadMore, loadingMore, onLoadMore, onOpen, onAct, onSnoozeMenu, onCursor, onSeen,
  onDismissHint, onAddAccount }: MessageListProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const listed = !glance || glance.othersOpen;
  const groups = listed ? groupMessages(messages, now) : [];
  const rowGlance = (message: Message, needs: boolean): RowGlance | undefined => {
    if (!glance) return undefined;
    const reason = glance.reasons[message.id];
    return needs
      ? { reason: reason && reasonText(i18n, reason, message.from), ask: glance.asks[message.id], mark: "never", onMark: glance.onMark }
      : { mark: "always", onMark: glance.onMark };
  };
  const row = (message: Message, needs = false) => (
    <MessageRow
      key={message.id}
      message={message}
      account={accountById[message.accountId]}
      showAccount={filter === "all" && !singleAccount}
      active={cursorId === message.id}
      fresh={freshIds.includes(message.id)}
      selecting={selected.length > 0}
      selected={selected.includes(message.id)}
      inStarred={inStarred}
      now={now}
      capabilities={capabilities}
      snoozeOpen={snoozeFor === message.id}
      removes={removes}
      onOpen={onOpen}
      onAct={onAct}
      onSelect={onToggleSelect}
      onSnoozeMenu={onSnoozeMenu}
      onHover={() => onCursor(message.id)}
      onLeave={() => freshIds.includes(message.id) && onSeen(message.id)}
      glance={rowGlance(message, needs)}
    />
  );
  return (
    <>
      {showHint && (
        <div className="hint" role="note">
          <p>{tRich(i18n, "list.hint", { key: <Kbd>?</Kbd> })}</p>
          <IconButton label={t("list.hideTip")} onClick={onDismissHint}><X size={13} /></IconButton>
        </div>
      )}
      {glance && (
        <section className="glance" aria-label={t("glance.label")}>
          <h2 className="verdict" aria-live="polite">{glance.checking && !glance.needs.length ? t("glance.checking") : verdictText(i18n, glance.needs.length, glance.sure)}</h2>
          {spam}
          {glance.needs.length > 0 && <ul className="rows">{glance.needs.map((m) => row(m, true))}</ul>}
          {glance.othersCount > 0 && (
            <button type="button" className={"others-row" + (glance.othersOpen ? " is-open" : "")} aria-expanded={glance.othersOpen} onClick={glance.onToggleOthers}>
              <span>{othersText(i18n, glance.othersCount, glance.sure)}</span>
              <CaretDown size={12} weight="bold" aria-hidden="true" />
            </button>
          )}
        </section>
      )}
      {groups.map((group) => (
        <section key={group.group} className="group" aria-label={groupLabel(i18n, group.group)}>
          <h3 className="group-label">{groupLabel(i18n, group.group)}</h3>
          <ul className="rows">{group.items.map((m) => row(m))}</ul>
        </section>
      ))}
      {remote.length > 0 && (
        <section className="group" aria-label={t("list.moreFromGmail")}>
          <h3 className="group-label">{t("list.moreFromGmail")}</h3>
          <ul className="rows">{remote.map((m) => row(m))}</ul>
        </section>
      )}
      {searching && <p className="list-note list-searching">{t("empty.searching")}</p>}
      {canLoadMore && listed && <LoadOlder loading={loadingMore} count={messages.length} onLoad={onLoadMore} />}
      <div className="list-end">
        {singleAccount && (
          <button type="button" className="add-row" onClick={onAddAccount}>
            <Plus size={14} />
            <span>
              <strong>{t("list.addAccount")}</strong>
              <span>{t("list.addAccountDetail")}</span>
            </span>
          </button>
        )}
      </div>
    </>
  );
}
