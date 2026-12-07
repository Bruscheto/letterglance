import { useEffect, useMemo } from "react";
import { forgetAccountToken } from "./auth.ts";
import { isAutomated } from "./client.ts";
import { useInboxes } from "./useInboxes.ts";
import { useMailActions } from "./useMailActions.ts";
import { useSharedState } from "./useSharedState.ts";
import { BADGE_COLOR, badgeCount, badgeText } from "../shared/badge.ts";
import {
  PRIMARY_ID, removeInbox, updateShared, withAccountMoved, withAccountPatch, withoutAccount,
} from "../shared/store.ts";
import type { SharedState } from "../shared/store.ts";
import type { Account, MailActions, MailSource, MailStatus, Settings, SigninChoice } from "../shared/types.ts";

const SIGNIN_PENDING_MS = 15 * 60_000;
const NO_ACCOUNTS: Account[] = [];

function openPage(page: string): void {
  chrome.tabs.create({ url: chrome.runtime.getURL(page) });
}

function mailStatus(configured: boolean, shared: SharedState, signedOut: boolean, hasData: boolean, refreshing: boolean): MailStatus {
  if (!configured) return "unconfigured";
  const pending = Date.now() - shared.signin.startedAt < SIGNIN_PENDING_MS;
  if (signedOut && !hasData) return pending ? "connecting" : "onboarding";
  return !hasData && refreshing ? "loading" : "ready";
}

/** Real Gmail for the extension popup. Returns null for the moment it takes to read saved state. */
export function useGmailMail(): MailSource | null {
  const configured = Boolean(chrome.runtime.getManifest().oauth2?.client_id);
  const shared = useSharedState();
  const accounts = shared?.accounts ?? NO_ACCOUNTS;
  const inbox = useInboxes(accounts, configured && Boolean(shared));
  const mail = useMailActions(inbox.inboxes, inbox.setError);
  const snoozed = shared?.snoozed;

  const accountIds = new Set(accounts.map((a) => a.id));
  const messages = accounts
    .flatMap((a) => (inbox.inboxes[a.id]?.messages ?? []).map((m) => ({ ...m, accountId: a.id, automated: isAutomated(m.from.email) })))
    .filter((m) => !mail.hidden[m.id] && !snoozed?.[m.id] && accountIds.has(m.accountId));
  // Cleared and snoozed mail leaves the count; the same id can be both, so count each message once.
  const unreadFor = (id: string): number => {
    const removed = (inbox.inboxes[id]?.messages ?? []).filter((m) => mail.hidden[m.id] === id || snoozed?.[m.id]?.accountId === id).length;
    return Math.max(0, (inbox.inboxes[id]?.total ?? 0) - removed);
  };
  const rows = accounts.map((account) => ({
    account,
    unread: unreadFor(account.id),
    people: messages.filter((m) => m.accountId === account.id && !m.automated).length,
  }));
  const total = rows.reduce((sum, row) => sum + row.unread, 0);
  const badge = shared ? badgeText(badgeCount(shared.settings, rows)) : null;

  useEffect(() => {
    if (badge === null) return;
    chrome.action.setBadgeText({ text: badge });
    chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  }, [badge]);

  const { load, markSeen } = inbox;
  const { notify } = mail.actions;
  const actions = useMemo<MailActions>(() => ({
    ...mail.actions,
    async refresh() {
      const { arrived, failed } = await load();
      if (failed) return;
      notify(!arrived.length ? "No new mail"
        : arrived.length === 1 ? `New message from ${arrived[0].from.name}` : `${arrived.length} new messages`);
    },
    retry: () => {
      load();
    },
    markSeen,
    receive: () => {},
    connect(choice: SigninChoice = "profile") {
      updateShared("signin", () => ({ startedAt: Date.now(), choice, error: null }));
      openPage(choice === "other" ? "add-account.html" : "signin.html");
    },
    cancelConnect: () => {
      updateShared("signin", (s) => ({ ...s, startedAt: 0 }));
    },
    addAccount: () => openPage("add-account.html"),
    reconnect: (id: string) => openPage(id === PRIMARY_ID ? "signin.html" : "add-account.html?email=" + encodeURIComponent(id)),
    updateAccount: (id: string, patch: Partial<Account>) => {
      updateShared("accounts", (list) => withAccountPatch(list, id, patch));
    },
    moveAccount: (id: string, delta: number) => {
      updateShared("accounts", (list) => withAccountMoved(list, id, delta));
    },
    async removeAccount(id: string) {
      if (id === PRIMARY_ID) return;
      await updateShared("accounts", (list) => withoutAccount(list, id));
      await Promise.all([removeInbox(id), forgetAccountToken(id)]);
      notify("Account removed");
    },
    updateSettings: (patch: Partial<Settings>) => {
      updateShared("settings", (settings) => ({ ...settings, ...patch }));
    },
  }), [mail.actions, load, markSeen, notify]);

  if (!shared) return null;
  const hasData = accounts.some((a) => inbox.inboxes[a.id]);
  return {
    source: "gmail",
    status: mailStatus(configured, shared, inbox.signedOut, hasData, inbox.refreshing),
    auth: { choice: shared.signin.choice, error: shared.signin.error },
    offline: inbox.offline,
    refreshing: inbox.refreshing && hasData,
    error: inbox.error,
    accounts: rows.map(({ account, unread }) => ({ ...account, unread, status: inbox.reconnect.includes(account.id) ? "reconnect" : "ok" })),
    messages,
    total,
    hasMore: accounts.some((a) => (inbox.inboxes[a.id]?.total ?? 0) > (inbox.inboxes[a.id]?.messages.length ?? 0)),
    lastChecked: Math.min(...accounts.map((a) => inbox.inboxes[a.id]?.updated ?? Date.now())),
    freshIds: inbox.freshIds,
    canReceive: false,
    toast: mail.toast,
    settings: shared.settings,
    capabilities: { archive: true, snooze: true, body: true, removePrimary: false },
    actions,
  };
}
