import { useEffect, useRef, useState } from "react";
import { Archive, Check, Clock, Paperclip, Plus, X } from "@phosphor-icons/react";
import { IconButton, Kbd, SnoozeMenu, Swatch } from "./ui.tsx";
import type { RowAction } from "./useInboxNavigation.ts";
import { groupLabel, shortTime } from "../shared/time.ts";
import type { GroupLabel } from "../shared/time.ts";
import type { AccountView, Capabilities, Message, SnoozeOptionId } from "../shared/types.ts";

const LEAVE_MS = 180;
const STICKY_LABEL = 36;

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

type OnAct = (kind: RowAction, id: string, option?: SnoozeOptionId) => void;

interface MessageRowProps {
  message: Message;
  account: AccountView | undefined;
  showAccount: boolean;
  active: boolean;
  fresh: boolean;
  now: number;
  capabilities: Capabilities;
  snoozeOpen: boolean;
  onOpen: (message: Message) => void;
  onAct: OnAct;
  onSnoozeMenu: (id: string | null) => void;
  onHover: () => void;
  onLeave: () => void;
}

function MessageRow({ message, account, showAccount, active, fresh, now, capabilities, snoozeOpen, onOpen, onAct, onSnoozeMenu, onHover, onLeave }: MessageRowProps) {
  const ref = useRef<HTMLLIElement>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (active && !ref.current?.matches(":hover")) revealInList(ref.current);
  }, [active]);

  function leave(kind: RowAction, option?: SnoozeOptionId) {
    setLeaving(true);
    setTimeout(() => onAct(kind, message.id, option), LEAVE_MS);
  }

  const classes = ["row", active && "is-active", fresh && "is-fresh", leaving && "is-leaving", snoozeOpen && "has-menu"];
  return (
    <li ref={ref} className={classes.filter(Boolean).join(" ")} data-color={showAccount ? account?.color : undefined}
      onPointerEnter={onHover} onPointerLeave={onLeave}>
      <button type="button" className="row-main" onClick={() => onOpen(message)}
        aria-label={`${message.from.name}: ${message.subject}${account ? `, in ${account.label}` : ""}`}>
        <span className="row-text">
          <span className="row-top">
            {showAccount && account && <Swatch color={account.color} />}
            <span className="sender" title={showAccount ? account?.label : undefined}>{message.from.name}</span>
            {fresh && <span className="new-tag">New</span>}
            {message.attachment && <Paperclip size={12} className="clip" aria-label="Has attachment" />}
            <time dateTime={new Date(message.receivedAt).toISOString()}>{shortTime(message.receivedAt, now)}</time>
          </span>
          <span className="subject">{message.subject}</span>
          <span className="snippet">{message.snippet}</span>
        </span>
      </button>
      <div className="row-actions">
        <IconButton label="Mark as read" shortcut="R" onClick={() => leave("read")}><Check size={15} /></IconButton>
        {capabilities.archive && (
          <IconButton label="Archive" shortcut="E" onClick={() => leave("archive")}><Archive size={15} /></IconButton>
        )}
        {capabilities.snooze && (
          <IconButton label="Snooze" shortcut="S" aria-expanded={snoozeOpen} onClick={() => onSnoozeMenu(snoozeOpen ? null : message.id)}>
            <Clock size={15} />
          </IconButton>
        )}
      </div>
      {snoozeOpen && <SnoozeMenu onClose={() => onSnoozeMenu(null)} onPick={(option) => leave("snooze", option)} />}
    </li>
  );
}

interface MessageListProps {
  messages: Message[];
  accountById: Record<string, AccountView | undefined>;
  filter: string;
  cursorId: string | null;
  snoozeFor: string | null;
  freshIds: string[];
  now: number;
  capabilities: Capabilities;
  showHint: boolean;
  singleAccount: boolean;
  hasMore: boolean;
  onOpen: (message: Message) => void;
  onAct: OnAct;
  onSnoozeMenu: (id: string | null) => void;
  onCursor: (id: string | null) => void;
  onSeen: (id: string) => void;
  onMarkAll: () => void;
  onDismissHint: () => void;
  onAddAccount: () => void;
}

export function MessageList({ messages, accountById, filter, cursorId, snoozeFor, freshIds, now, capabilities, showHint, singleAccount,
  hasMore, onOpen, onAct, onSnoozeMenu, onCursor, onSeen, onMarkAll, onDismissHint, onAddAccount }: MessageListProps) {
  const groups = groupMessages(messages, now);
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
          <ul className="rows">
            {group.items.map((message) => (
              <MessageRow
                key={message.id}
                message={message}
                account={accountById[message.accountId]}
                showAccount={filter === "all" && !singleAccount}
                active={cursorId === message.id}
                fresh={freshIds.includes(message.id)}
                now={now}
                capabilities={capabilities}
                snoozeOpen={snoozeFor === message.id}
                onOpen={onOpen}
                onAct={onAct}
                onSnoozeMenu={onSnoozeMenu}
                onHover={() => onCursor(message.id)}
                onLeave={() => freshIds.includes(message.id) && onSeen(message.id)}
              />
            ))}
          </ul>
        </section>
      ))}
      <div className="list-end">
        {messages.length > 1 && (
          <button type="button" className="text-btn" onClick={onMarkAll}>Mark all {messages.length} as read</button>
        )}
        {hasMore && <p className="list-note">Only the 10 newest unread messages per account are shown. Open Gmail for the rest.</p>}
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
