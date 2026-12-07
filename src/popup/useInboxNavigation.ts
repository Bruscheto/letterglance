import { useMemo, useState } from "react";
import type { AccountView, MailSource, Message, SnoozeOptionId } from "../shared/types.ts";

export type RowAction = "read" | "archive" | "snooze";

export type View =
  | { name: "inbox" }
  | { name: "settings" }
  /** The message view keeps the list order it opened with, so neighbours stay put while mail is cleared. */
  | { name: "peek"; id: string; snapshot: Message; order: string[] };

export interface PeekPosition {
  index: number;
  count: number;
  hasPrev: boolean;
  hasNext: boolean;
}

/** The snooze menu is open for a list row (its message id) or in the message view. */
export const PEEK_MENU = "peek";

const INBOX: View = { name: "inbox" };

function step(list: Message[], id: string | null, delta: number): string | null {
  if (!list.length) return null;
  const index = list.findIndex((m) => m.id === id);
  if (index === -1) return list[0].id;
  return list[Math.min(list.length - 1, Math.max(0, index + delta))].id;
}

/** Which view is open, which account is shown, where the keyboard cursor is, and how actions move between messages. */
export function useInboxNavigation(mail: MailSource) {
  const { accounts, messages, settings, actions } = mail;
  const [view, setView] = useState<View>(INBOX);
  const [filter, setFilter] = useState("all");
  const [cursor, setCursor] = useState<string | null>(null);
  const [snoozeFor, setSnoozeFor] = useState<string | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);

  const accountById = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])) as Record<string, AccountView | undefined>, [accounts]);
  const activeFilter = filter !== "all" && accountById[filter] ? filter : "all";
  const visible = useMemo(
    () => messages.filter((m) => activeFilter === "all" || m.accountId === activeFilter).sort((a, b) => b.receivedAt - a.receivedAt),
    [messages, activeFilter],
  );
  const isVisible = (id: string) => visible.some((m) => m.id === id);
  const cursorId = cursor && isVisible(cursor) ? cursor : null;
  const filterAccount = accountById[activeFilter];

  function apply(kind: RowAction, ids: string[], option?: SnoozeOptionId) {
    if (kind === "read") actions.markRead(ids);
    if (kind === "archive") actions.archive(ids);
    if (kind === "snooze" && option) actions.snooze(ids, option);
  }

  function actOnRow(kind: RowAction, id: string, option?: SnoozeOptionId) {
    setSnoozeFor(null);
    if (cursorId === id) {
      const index = visible.findIndex((m) => m.id === id);
      setCursor(visible[index + 1]?.id ?? visible[index - 1]?.id ?? null);
    }
    apply(kind, [id], option);
  }

  function showMessage(message: Message, order: string[]) {
    setCursor(message.id);
    setView({ name: "peek", id: message.id, snapshot: message, order });
    actions.markSeen(message.id);
    if (settings.markOnOpen && isVisible(message.id)) actions.markRead([message.id]);
  }

  function openPeek(message: Message) {
    setSnoozeFor(null);
    showMessage(message, visible.map((m) => m.id));
  }

  const peekView = view.name === "peek" ? view : null;
  const peekMessage = peekView ? visible.find((m) => m.id === peekView.id) ?? peekView.snapshot : null;
  const peekOrder = peekView ? peekView.order.filter((id) => id === peekView.id || isVisible(id)) : [];
  const peekIndex = peekView ? peekOrder.indexOf(peekView.id) : -1;
  const peekPosition: PeekPosition = { index: peekIndex, count: peekOrder.length, hasPrev: peekIndex > 0, hasNext: peekIndex < peekOrder.length - 1 };

  const peekNeighbors = [peekOrder[peekIndex - 1], peekOrder[peekIndex + 1]]
    .map((id) => visible.find((m) => m.id === id))
    .filter((m): m is Message => Boolean(m));

  function peekStep(delta: number) {
    const next = visible.find((m) => m.id === peekOrder[peekIndex + delta]);
    if (peekView && next) showMessage(next, peekView.order);
  }

  /** Acts on the open message, then moves to the next one (or back to the list when none is left). */
  function peekAct(kind: RowAction, option?: SnoozeOptionId) {
    if (!peekView) return;
    setSnoozeFor(null);
    if (isVisible(peekView.id)) apply(kind, [peekView.id], option);
    const next = visible.find((m) => m.id === (peekOrder[peekIndex + 1] ?? peekOrder[peekIndex - 1]));
    if (!next) {
      setView(INBOX);
      setCursor(null);
      return;
    }
    showMessage(next, peekOrder.filter((id) => id !== peekView.id));
  }

  function chooseFilter(id: string) {
    setFilter(id);
    setCursor(null);
    setSnoozeFor(null);
  }

  function back() {
    if (keysOpen) return setKeysOpen(false);
    if (snoozeFor) return setSnoozeFor(null);
    setView(INBOX);
  }

  function moveCursor(delta: number) {
    setCursor(step(visible, cursorId, delta));
  }

  return {
    view, setView, showInbox: () => setView(INBOX),
    activeFilter, chooseFilter, filterAccount, accountById, visible,
    cursorId, setCursor, moveCursor,
    snoozeFor, setSnoozeFor, keysOpen, setKeysOpen,
    actOnRow, openPeek, back,
    peek: peekMessage ? { message: peekMessage, neighbors: peekNeighbors, position: peekPosition, isUnread: isVisible(peekMessage.id), step: peekStep, act: peekAct } : null,
  };
}

export type InboxNavigation = ReturnType<typeof useInboxNavigation>;
