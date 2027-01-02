import { useShortcuts } from "./hooks.ts";
import { PEEK_MENU, SELECTION_MENU, isUnread } from "./useInboxNavigation.ts";
import type { InboxNavigation, RowAction } from "./useInboxNavigation.ts";
import { gmailUrl, stepSize } from "../shared/model.ts";
import type { MailSource } from "../shared/types.ts";

const MAX_ACCOUNT_KEYS = 9;

/**
 * Keyboard triage: J/K move, Enter opens, R/E/#/S act (on the selection when there is one), X selects, / searches,
 * V switches lists, * stars, Shift+R replies, Shift+A replies to all, U undoes, 0–9 switch accounts,
 * +/− resize. Escape goes back, and leaves when there is nothing to go back from.
 */
export function useInboxShortcuts(mail: MailSource, nav: InboxNavigation, onExternal?: () => void, onLeave?: () => void): void {
  const { accounts, capabilities, actions, settings, toast } = mail;
  const { view, peek, cursorId, visible, selected } = nav;
  const inList = view.name === "inbox";
  const ready = mail.status === "ready" || mail.status === "loading";
  const cursorMessage = () => visible.find((m) => m.id === cursorId);
  const undo = () => toast && !toast.info && actions.undo();

  /** In the message view acts on the open message, in the list on the selection or the cursor row. */
  function act(kind: RowAction) {
    if (peek) return (peek.isUnread || kind === "trash") && peek.act(kind);
    if (selected.length) return nav.bulk(kind);
    const message = cursorMessage();
    if (message && isUnread(message)) nav.actOnRow(kind, message.id);
  }

  function snooze() {
    if (peek) return peek.isUnread && nav.setSnoozeFor(PEEK_MENU);
    if (selected.length) return nav.setSnoozeFor(SELECTION_MENU);
    const message = cursorMessage();
    if (message && isUnread(message)) nav.setSnoozeFor(message.id);
  }

  const accountKeys = Object.fromEntries(
    ["0", ...accounts.slice(0, MAX_ACCOUNT_KEYS).map((_, i) => String(i + 1))]
      .map((key, i) => [key, () => inList && nav.chooseFilter(i === 0 ? "all" : accounts[i - 1].id)]),
  );

  useShortcuts({
    ...accountKeys,
    j: () => (peek ? peek.step(1) : nav.moveCursor(1)),
    k: () => (peek ? peek.step(-1) : nav.moveCursor(-1)),
    arrowdown: () => inList && nav.moveCursor(1),
    arrowup: () => inList && nav.moveCursor(-1),
    enter: () => inList && cursorMessage() && nav.openPeek(cursorMessage()!),
    o: () => inList && cursorMessage() && nav.openPeek(cursorMessage()!),
    r: () => act("read"),
    e: () => capabilities.archive && act("archive"),
    "#": () => act("trash"),
    s: () => capabilities.snooze && snooze(),
    x: () => inList && cursorId && nav.toggleSelect(cursorId),
    "/": () => inList && nav.openSearch(),
    v: () => inList && nav.cycleMode(),
    "*": () => (peek ? peek.toggleStar() : cursorMessage() && nav.toggleStar(cursorMessage()!)),
    "shift+r": () => peek && nav.setReplyOpen(true),
    "shift+a": () => {
      if (!peek) return;
      nav.setReplyAll(peek.message.id, true);
      nav.setReplyOpen(true);
    },
    u: undo,
    "mod+z": undo,
    g: onExternal ?? (() => window.open(gmailUrl(peek ? nav.accountById[peek.message.accountId] : nav.filterAccount, peek?.message), "_blank", "noreferrer")),
    "?": () => nav.setKeysOpen((open) => !open),
    escape: () => nav.back() || onLeave?.(),
  }, ready && view.name !== "settings");

  const resize = (delta: number) => actions.updateSettings({ size: stepSize(settings.size, delta) });
  useShortcuts({ "=": () => resize(1), "+": () => resize(1), "-": () => resize(-1) });
  useShortcuts({ escape: nav.showInbox }, view.name === "settings");
}
