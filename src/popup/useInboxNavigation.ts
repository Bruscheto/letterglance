import { useEffect, useMemo, useRef, useState } from "react";
import { matchesQuery } from "../shared/model.ts";
import { ReplyCancelledError } from "../shared/errors.ts";
import { EMPTY_GLANCE, isJudgeable, isSettled, needsYou, withJudgement } from "../shared/glance.ts";
import type { GlanceReason, Judgement } from "../shared/glance.ts";
import type { AccountView, ListMode, MailSource, Message, ReplyTarget } from "../shared/types.ts";

export type RowAction = "read" | "archive" | "trash" | "snooze" | "star" | "unstar";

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

/** The snooze menu is open for a list row (its message id), in the message view, or for the selection. */
export const PEEK_MENU = "peek";
export const SELECTION_MENU = "selection";

/** Labels are "list.<id>" in the dictionary. */
export const LIST_MODES: readonly { id: ListMode }[] = [{ id: "inbox" }, { id: "people" }, { id: "starred" }];

/** The inbox split by the glance: what needs the user first, everything else folded under one row. */
export interface GlanceSplit {
  needs: Message[];
  others: Message[];
  /** Unread that can wait, including older mail not loaded yet. */
  othersCount: number;
  othersOpen: boolean;
  reasons: Record<string, GlanceReason>;
  /** False while a sender's history is still being looked up. */
  settled: boolean;
  /** All unread mail is listed and judged, so "nothing needs you" can be said plainly. */
  sure: boolean;
  /** Needs-you mail by the rule the badge counts with, or by this list: seeing the list settles both. */
  seenIds: string[];
}

/** Assist's judgements, and the clock that ends a code's time. */
interface GlanceInput {
  now: number;
  judgement: (messageId: string) => Judgement | undefined;
}

const INBOX: View = { name: "inbox" };
/** Gmail is searched once typing pauses, and only for queries this long. */
const SEARCH_DELAY_MS = 350;
const MIN_REMOTE_QUERY = 2;

export const isUnread = (message: Message): boolean => message.unread !== false;
const newestFirst = (a: Message, b: Message): number => b.receivedAt - a.receivedAt;

function step(list: Message[], id: string | null, delta: number): string | null {
  if (!list.length) return null;
  const index = list.findIndex((m) => m.id === id);
  if (index === -1) return list[0].id;
  return list[Math.min(list.length - 1, Math.max(0, index + delta))].id;
}

/**
 * Which view and list are open, which account is shown, the search, the selection, where the keyboard cursor is,
 * and how actions move between messages.
 */
export function useInboxNavigation(mail: MailSource, { now, judgement }: GlanceInput) {
  const { accounts, messages, settings, actions } = mail;
  const [view, setView] = useState<View>(INBOX);
  const [filter, setFilter] = useState("all");
  const [mode, setMode] = useState<ListMode>("inbox");
  /** null while search is closed. */
  const [query, setQuery] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [snoozeFor, setSnoozeFor] = useState<string | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** Messages whose reply goes to everyone. Each reply starts with the sender alone. */
  const [replyAll, setReplyAllFor] = useState<Record<string, boolean>>({});
  /** Messages whose sender was asked to stop while the popup is open. */
  const [unsubscribed, setUnsubscribed] = useState<string[]>([]);
  /** Each opening starts with the mail that can wait folded away. */
  const [othersOpen, setOthersOpen] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;

  // An undone reply from an earlier opening comes back into its message's reply box.
  const { restoredReply } = mail;
  useEffect(() => {
    if (!restoredReply) return;
    setDrafts((prev) => ({ ...prev, [restoredReply.messageId]: restoredReply.text }));
    setReplyAllFor((prev) => ({ ...prev, [restoredReply.messageId]: restoredReply.all }));
    const current = viewRef.current;
    if (current.name === "peek" && current.id === restoredReply.messageId) setReplyOpen(true);
  }, [restoredReply]);

  const accountById = useMemo(() => Object.fromEntries(accounts.map((a) => [a.id, a])) as Record<string, AccountView | undefined>, [accounts]);
  const activeFilter = filter !== "all" && accountById[filter] ? filter : "all";
  const filterAccount = accountById[activeFilter];
  const term = query?.trim() ?? "";

  const fits = (m: Message) => (activeFilter === "all" || m.accountId === activeFilter)
    && (mode === "starred" ? m.starred === true : mode === "people" ? !m.automated : true);
  const listed = (mode === "starred" ? mail.starred ?? [] : messages).filter((m) => fits(m) && (!term || matchesQuery(m, term))).sort(newestFirst);
  const searchDone = mail.search?.query === term && !mail.search.loading;
  const remote = term && mail.search?.query === term
    ? mail.search.results.filter((m) => fits(m) && !listed.some((l) => l.id === m.id))
    : [];
  const searching = term.length >= MIN_REMOTE_QUERY && !searchDone;
  const glance = mode === "inbox" && query === null ? splitGlance(listed) : null;
  /** Everything the list shows, in order: the cursor, the message view and J/K move through this. */
  const visible = glance ? (othersOpen ? [...glance.needs, ...glance.others] : glance.needs) : query !== null && !term ? listed.slice(0, 5) : [...listed, ...remote];

  function splitGlance(list: Message[]): GlanceSplit {
    const contextOf = (m: Message) => mail.glance[m.accountId] ?? EMPTY_GLANCE;
    const results = list.map((m) => ({ message: m, result: withJudgement(m, contextOf(m), now, judgement(m.id)) }));
    const needs = results.filter((r) => r.result.needs).map((r) => r.message);
    const others = results.filter((r) => !r.result.needs).map((r) => r.message);
    const unread = activeFilter === "all" ? mail.total : filterAccount?.unread ?? 0;
    const settled = list.every((m) => isSettled([m], contextOf(m)));
    const othersCount = Math.max(others.length, unread - needs.length);
    return {
      needs,
      others,
      othersCount,
      othersOpen,
      reasons: Object.fromEntries(results.flatMap((r) => (r.result.reason ? [[r.message.id, r.result.reason]] : []))),
      settled,
      sure: settled && othersCount === others.length && list.every((m) => !isJudgeable(m, contextOf(m)) || judgement(m.id)),
      seenIds: results.filter((r) => r.result.needs || needsYou(r.message, contextOf(r.message), now).needs).map((r) => r.message.id),
    };
  }

  const known = (id: string): Message | undefined => visible.find((m) => m.id === id)
    ?? [...messages, ...(mail.starred ?? []), ...(mail.search?.results ?? [])].find((m) => m.id === id);
  const isVisible = (id: string) => visible.some((m) => m.id === id);
  const cursorId = cursor && isVisible(cursor) ? cursor : null;
  const selected = selection.filter((id) => visible.some((m) => m.id === id && isUnread(m)));

  useEffect(() => {
    if (term.length < MIN_REMOTE_QUERY) {
      actions.search("");
      return undefined;
    }
    const timer = setTimeout(() => actions.search(term), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [term, actions.search]);

  useEffect(() => {
    if (mode === "starred") actions.loadStarred();
  }, [mode, actions.loadStarred]);

  /** Whether the action takes the message out of the current list. */
  function removes(kind: RowAction, message: Message): boolean {
    if (kind === "trash") return true;
    if (!isUnread(message) && kind !== "unstar") return false;
    if (mode === "starred") return kind === "unstar";
    return kind === "read" || kind === "archive" || kind === "snooze";
  }

  function apply(kind: RowAction, ids: string[], until?: number) {
    if (kind === "read") actions.markRead(ids);
    if (kind === "archive") actions.archive(ids);
    if (kind === "trash") actions.trash(ids.map(known).filter((m): m is Message => Boolean(m)));
    if (kind === "snooze" && until) actions.snooze(ids, until);
    if (kind === "star" || kind === "unstar") actions.setStarred(ids, kind === "star");
  }

  /** Keeps the cursor on the list when the rows it points at leave. */
  function moveCursorPast(ids: string[]) {
    if (!cursorId || !ids.includes(cursorId)) return;
    const index = visible.findIndex((m) => m.id === cursorId);
    const after = visible.slice(index + 1).find((m) => !ids.includes(m.id));
    const before = visible.slice(0, index).reverse().find((m) => !ids.includes(m.id));
    setCursor(after?.id ?? before?.id ?? null);
  }

  function actOnRow(kind: RowAction, id: string, until?: number) {
    setSnoozeFor(null);
    const message = known(id);
    if (message && removes(kind, message)) moveCursorPast([id]);
    apply(kind, [id], until);
  }

  function bulk(kind: RowAction, until?: number) {
    if (!selected.length) return;
    setSnoozeFor(null);
    setSelection([]);
    moveCursorPast(selected);
    apply(kind, selected, until);
  }

  function toggleSelect(id: string) {
    const message = known(id);
    if (!message || !isUnread(message)) return;
    setSelection((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }

  function toggleStar(message: Message) {
    apply(message.starred ? "unstar" : "star", [message.id]);
  }

  function showMessage(message: Message, order: string[]) {
    setCursor(message.id);
    setReplyOpen(false);
    setView({ name: "peek", id: message.id, snapshot: message, order });
    actions.markSeen(message.id);
    if (settings.markOnOpen && isUnread(message) && (isVisible(message.id) || listed.some(m => m.id === message.id))) actions.markRead([message.id]);
  }

  function openPeek(message: Message) {
    setSnoozeFor(null);
    showMessage(message, (isVisible(message.id) ? visible : listed).map((m) => m.id));
  }

  const peekView = view.name === "peek" ? view : null;
  const peekMessage = peekView ? known(peekView.id) ?? peekView.snapshot : null;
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
  function peekAct(kind: RowAction, until?: number) {
    if (!peekView) return;
    setSnoozeFor(null);
    // Read mail has left the inbox list but can still be deleted.
    if (kind === "trash") actions.trash([known(peekView.id) ?? peekView.snapshot]);
    else if (isVisible(peekView.id)) apply(kind, [peekView.id], until);
    const next = visible.find((m) => m.id === (peekOrder[peekIndex + 1] ?? peekOrder[peekIndex - 1]));
    if (!next) {
      setView(INBOX);
      setCursor(null);
      return;
    }
    showMessage(next, peekOrder.filter((id) => id !== peekView.id));
  }

  /** Sends after the undo window. Undo, or a failed send, puts the text and the choice of recipients back in the reply box. */
  function sendReply(message: Message, text: string, target: ReplyTarget) {
    setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== message.id)));
    setReplyAll(message.id, false);
    setReplyOpen(false);
    actions.reply(message, text, target).catch((error: unknown) => {
      setDrafts((prev) => ({ ...prev, [message.id]: text }));
      setReplyAll(message.id, target.all);
      const current = viewRef.current;
      if (error instanceof ReplyCancelledError && current.name === "peek" && current.id === message.id) setReplyOpen(true);
    });
  }

  async function unsubscribe(message: Message): Promise<void> {
    await actions.unsubscribe(message);
    setUnsubscribed((prev) => [...prev, message.id]);
  }

  function setDraft(id: string, text: string) {
    setDrafts((prev) => ({ ...prev, [id]: text }));
  }

  function setReplyAll(id: string, all: boolean) {
    setReplyAllFor((prev) => ({ ...prev, [id]: all }));
  }

  function resetList() {
    setCursor(null);
    setSelection([]);
    setSnoozeFor(null);
  }

  function chooseFilter(id: string) {
    setFilter(id);
    resetList();
  }

  function chooseMode(next: ListMode) {
    setMode(next);
    resetList();
  }

  function cycleMode() {
    const index = LIST_MODES.findIndex((m) => m.id === mode);
    chooseMode(LIST_MODES[(index + 1) % LIST_MODES.length].id);
  }

  function openSearch() {
    setCursor(null);
    setQuery((current) => current ?? "");
    setSnoozeFor(null);
  }

  function closeSearch() {
    setQuery(null);
    setCursor(null);
  }

  function showInbox() {
    setReplyOpen(false);
    setView(INBOX);
  }

  /** Closes the innermost thing that is open. False when there was nothing. */
  function back(): boolean {
    if (keysOpen) setKeysOpen(false);
    else if (snoozeFor) setSnoozeFor(null);
    else if (view.name === "peek" && replyOpen) setReplyOpen(false);
    else if (view.name !== "inbox") showInbox();
    else if (selected.length) setSelection([]);
    else if (query !== null) closeSearch();
    else return false;
    return true;
  }

  function moveCursor(delta: number) {
    setCursor(step(visible, cursorId, delta));
  }

  return {
    view, setView, showInbox,
    mode, chooseMode, cycleMode,
    activeFilter, chooseFilter, filterAccount, accountById,
    query, setQuery, openSearch, closeSearch, term, searching,
    listed, remote, visible, glance, toggleOthers: () => setOthersOpen((open) => !open),
    cursorId, setCursor, moveCursor,
    selected, toggleSelect, clearSelection: () => setSelection([]), bulk,
    snoozeFor, setSnoozeFor, keysOpen, setKeysOpen,
    actOnRow, removes, openPeek, back, toggleStar,
    replyOpen, setReplyOpen, drafts, setDraft, replyAll, setReplyAll, sendReply,
    peek: peekMessage ? {
      message: peekMessage, neighbors: peekNeighbors, position: peekPosition,
      isUnread: isUnread(peekMessage) && isVisible(peekMessage.id),
      unsubscribed: unsubscribed.includes(peekMessage.id), unsubscribe: () => unsubscribe(peekMessage),
      step: peekStep, act: peekAct, toggleStar: () => toggleStar(peekMessage),
    } : null,
  };
}

export type InboxNavigation = ReturnType<typeof useInboxNavigation>;
