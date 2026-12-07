import { useShortcuts } from "./hooks.ts";
import { PEEK_MENU } from "./useInboxNavigation.ts";
import type { InboxNavigation } from "./useInboxNavigation.ts";
import { gmailUrl, stepSize } from "../shared/model.ts";
import type { MailSource } from "../shared/types.ts";

const MAX_ACCOUNT_KEYS = 9;

/** Keyboard triage: J/K move, Enter opens, R/E/S act, U undoes, 0–9 switch accounts, +/− resize. */
export function useInboxShortcuts(mail: MailSource, nav: InboxNavigation): void {
  const { accounts, capabilities, actions, settings, toast } = mail;
  const { view, peek, cursorId, visible } = nav;
  const inList = view.name === "inbox";
  const ready = mail.status === "ready" || mail.status === "loading";
  const cursorMessage = () => visible.find((m) => m.id === cursorId);
  const undo = () => toast && !toast.info && actions.undo();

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
    r: () => (peek ? peek.act("read") : cursorId && nav.actOnRow("read", cursorId)),
    e: () => capabilities.archive && (peek ? peek.act("archive") : cursorId && nav.actOnRow("archive", cursorId)),
    s: () => capabilities.snooze && (peek ? nav.setSnoozeFor(PEEK_MENU) : cursorId && nav.setSnoozeFor(cursorId)),
    u: undo,
    "mod+z": undo,
    g: () => window.open(gmailUrl(peek ? nav.accountById[peek.message.accountId] : nav.filterAccount, peek?.message), "_blank", "noreferrer"),
    "?": () => nav.setKeysOpen((open) => !open),
    escape: nav.back,
  }, ready && view.name !== "settings");

  const resize = (delta: number) => actions.updateSettings({ size: stepSize(settings.size, delta) });
  useShortcuts({ "=": () => resize(1), "+": () => resize(1), "-": () => resize(-1) });
  useShortcuts({ escape: nav.showInbox }, view.name === "settings");
}
