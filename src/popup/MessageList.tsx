import { useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent } from "react";
import { Archive, Check, Clock, Paperclip, Plus, Star, X } from "@phosphor-icons/react";
import { IconButton, Kbd, SnoozeMenu, Swatch } from "./ui.tsx";
import { isUnread } from "./useInboxNavigation.ts";
import type { RowAction } from "./useInboxNavigation.ts";
import { groupLabel, shortTime } from "../shared/time.ts";
import type { GroupLabel } from "../shared/time.ts";
import type { AccountView, Capabilities, Message } from "../shared/types.ts";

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

function groupMessages(messages: Message[], now: number): { label: GroupLabel; items: Message[] }[] {
  return messages.reduce<{ label: GroupLabel; items: Message[] }[]>((groups, message) => {
    const label = groupLabel(message.receivedAt, now);
    const last = groups.at(-1);
    if (last?.label === label) return [...groups.slice(0, -1), { label, items: [...last.items, message] }];
    return [...groups, { label, items: [message] }];
  }, []);
}

type OnAct = (kind: RowAction, id: string, until?: number) => void;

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
}

function MessageRow({ message, account, showAccount, active, fresh, selecting, selected, inStarred, now, capabilities, snoozeOpen, removes,
  onOpen, onAct, onSelect, onSnoozeMenu, onHover, onLeave }: MessageRowProps) {
  const ref = useRef<HTMLLIElement>(null);
  const [leaving, setLeaving] = useState(false);
  const unread = isUnread(message);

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
  const actionCount = triage + (inStarred ? 1 : 0);
  const classes = ["row", active && "is-active", fresh && "is-fresh", leaving && "is-leaving", snoozeOpen && "has-menu",
    selected && "is-selected", !unread && "is-read", !actionCount && "no-actions"];
  return (
    <li ref={ref} className={classes.filter(Boolean).join(" ")} data-color={showAccount ? account?.color : undefined}
      style={{ "--actions": actionCount } as CSSProperties} onPointerEnter={onHover} onPointerLeave={onLeave}>
      <button type="button" className="row-main" onClick={click} aria-pressed={selecting && unread ? selected : undefined}
        aria-label={`${message.from.name}: ${message.subject}${account ? `, in ${account.label}` : ""}${unread ? "" : ", read"}`}>
        <span className="row-text">
          <span className="row-top">
            {selecting && unread && <span className="row-check" aria-hidden="true">{selected && <Check size={10} weight="bold" />}</span>}
            {showAccount && account && <Swatch color={account.color} />}
            <span className="sender" title={showAccount ? account?.label : undefined}>{message.from.name}</span>
            {fresh && <span className="new-tag">New</span>}
            {message.starred && !inStarred && <Star size={11} weight="fill" className="star-mark" aria-label="Starred" />}
            {message.attachment && <Paperclip size={12} className="clip" aria-label="Has attachment" />}
            <time dateTime={new Date(message.receivedAt).toISOString()}>{shortTime(message.receivedAt, now)}</time>
          </span>
          <span className="subject">{message.subject}</span>
          <span className="snippet">{message.snippet}</span>
        </span>
      </button>
      {actionCount > 0 && (
        <div className="row-actions">
          {unread && <IconButton label="Mark as read" shortcut="R" onClick={() => leave("read")}><Check size={15} /></IconButton>}
          {unread && capabilities.archive && (
            <IconButton label="Archive" shortcut="E" onClick={() => leave("archive")}><Archive size={15} /></IconButton>
          )}
          {unread && capabilities.snooze && (
            <IconButton label="Snooze" shortcut="S" aria-expanded={snoozeOpen} onClick={() => onSnoozeMenu(snoozeOpen ? null : message.id)}>
              <Clock size={15} />
            </IconButton>
          )}
          {inStarred && (
            <IconButton label="Remove star" shortcut="*" onClick={() => leave("unstar")}><Star size={15} weight="fill" /></IconButton>
          )}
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
  const ref = useRef<HTMLDivElement>(null);
  const [auto, setAuto] = useState(true);
  const load = () => onLoad().then((added) => setAuto(added > 0));

  useEffect(() => {
    const element = ref.current;
    if (!auto || loading || !element) return;
    // Observing again after each load also covers an end that is still in view once the new rows are in.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      load();
    }, { root: element.closest(".scroll"), rootMargin: LOAD_AHEAD });
    observer.observe(element);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load only reads props of this render
  }, [auto, loading, count]);

  return (
    <div ref={ref} className="load-older" aria-live="polite">
      {loading ? <p className="list-note">Loading older mail…</p>
        : <button type="button" className="text-btn list-end-btn" onClick={load}>Load older mail</button>}
    </div>
  );
}

interface MessageListProps {
  messages: Message[];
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

export function MessageList({ messages, remote, searching, selected, inStarred, removes, onToggleSelect, accountById, filter, cursorId, snoozeFor,
  freshIds, now, capabilities, showHint, singleAccount, canLoadMore, loadingMore, onLoadMore, onOpen, onAct, onSnoozeMenu, onCursor, onSeen,
  onDismissHint, onAddAccount }: MessageListProps) {
  const groups = groupMessages(messages, now);
  const row = (message: Message) => (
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
    />
  );
  return (
    <>
      {showHint && (
        <div className="hint" role="note">
          <p>Hover for actions or press <Kbd>?</Kbd> for shortcuts.</p>
          <IconButton label="Hide tip" onClick={onDismissHint}><X size={13} /></IconButton>
        </div>
      )}
      {groups.map((group) => (
        <section key={group.label} className="group" aria-label={group.label}>
          <h3 className="group-label">{group.label}</h3>
          <ul className="rows">{group.items.map(row)}</ul>
        </section>
      ))}
      {remote.length > 0 && (
        <section className="group" aria-label="More from Gmail">
          <h3 className="group-label">More from Gmail</h3>
          <ul className="rows">{remote.map(row)}</ul>
        </section>
      )}
      {searching && <p className="list-note list-searching">Searching all of Gmail…</p>}
      {canLoadMore && <LoadOlder loading={loadingMore} count={messages.length} onLoad={onLoadMore} />}
      <div className="list-end">
        {singleAccount && (
          <button type="button" className="add-row" onClick={onAddAccount}>
            <Plus size={14} />
            <span>
              <strong>Add another Gmail account</strong>
              <span>Check work and personal mail in one list.</span>
            </span>
          </button>
        )}
      </div>
    </>
  );
}
