import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { gmailId, knownKey, messageKey } from "../shared/messageKey.ts";
import { forgetAccountToken } from "./auth.ts";
import { STARRED_QUERY, isAutomated, searchQuery } from "./client.ts";
import { firstName, unseenNeeds } from "../shared/glance.ts";
import { removeGlanceCache } from "./glance.ts";
import { removeSignature } from "./signature.ts";
import { changeSpam, removeSpamCache, setSpamMatch } from "./spam.ts";
import { useGlance } from "./useGlance.ts";
import { useSpam } from "./useSpam.ts";
import { useInboxes } from "./useInboxes.ts";
import { useSeenMail } from "./useSeenMail.ts";
import { useMailActions } from "./useMailActions.ts";
import { useRemoteList } from "./useRemoteList.ts";
import { useUnsent } from "./useUnsent.ts";
import { useSignatures } from "./useSignatures.ts";
import { useSharedState } from "./useSharedState.ts";
import { requestCheck, requestTestNotification } from "../extension/messages.ts";
import { BADGE_COLOR, badgeCount, badgeText } from "../shared/badge.ts";
import { describeError } from "../shared/errors.ts";
import { displayLabel } from "../shared/model.ts";
import { useI18nFor } from "../i18n/react.tsx";
import {
  checkStatus, isSnoozed, removeInbox, subscribeCheckedAt, updateShared, withAccountMoved, withAccountPatch, withoutAccount, writeStarred,
} from "../shared/store.ts";
import type { PopupStart } from "./startup.ts";
import type { ListSnapshot, SharedState } from "../shared/store.ts";
import type { Account, MailActions, MailSource, MailStatus, Message, ReplyTarget, Sender, SenderMark, Settings, SpamMatch } from "../shared/types.ts";

/** While a refresh runs, the verdict from mail this recent stays; the worker normally checks every 30 seconds. */
const ANSWER_FRESH_MS = 5 * 60_000;
const SIGNIN_PENDING_MS = 15 * 60_000;
/** Starred is shown from cache and checked again after this long; it also refreshes on Refresh. */
const STARRED_FRESH_MS = 60_000;
/** Typing a query again (backspace, retype) within this long reuses its results. */
const SEARCH_FRESH_MS = 2 * 60_000;
const STARRED = "starred";

const saveStarred = (_key: string, snapshot: ListSnapshot) => {
  writeStarred(snapshot).catch((error: unknown) => console.warn("Letterglance could not keep starred mail", error));
};

function openPage(page: string): void {
  chrome.tabs.create({ url: chrome.runtime.getURL(page) });
}

function mailStatus(configured: boolean, shared: SharedState, hasData: boolean, refreshing: boolean): MailStatus {
  if (!configured) return "unconfigured";
  const pending = Date.now() - shared.signin.startedAt < SIGNIN_PENDING_MS;
  if (!shared.accounts.length) return pending ? "connecting" : "onboarding";
  return !hasData && refreshing ? "loading" : "ready";
}

/** Real Gmail for the extension popup, starting from state read before the first render. */
export function useGmailMail(start: PopupStart): MailSource {
  const { configured } = start;
  const shared = useSharedState(start.shared);
  const i18n = useI18nFor(shared.settings.interfaceLanguage);
  const liveI18n = useRef(i18n);
  liveI18n.current = i18n;
  const accounts = shared.accounts;
  const cleared = useRef<Record<string, string>>({});
  const isCleared = useCallback((key: string): boolean => key in cleared.current, []);
  const inbox = useInboxes(accounts, configured, start.inboxes, isCleared);
  const inboxMessages = accounts.flatMap((a) => (inbox.inboxes[a.id]?.messages ?? []).map((m) => ({ ...m, accountId: a.id })));
  const starredList = useRemoteList(accounts, inboxMessages, inbox.setError, {
    freshMs: STARRED_FRESH_MS, initial: start.starred && { key: STARRED, snapshot: start.starred }, onLoaded: saveStarred,
  });
  const searchList = useRemoteList(accounts, inboxMessages, inbox.setError, { freshMs: SEARCH_FRESH_MS });
  const mail = useMailActions(inbox.inboxes, [...(starredList.messages ?? []), ...(searchList.messages ?? [])], start.bodies, i18n);
  const { trashed } = mail;
  const gone = { ...mail.hidden, ...trashed };
  cleared.current = gone;
  const glance = useGlance(accounts, inbox.inboxes, start.glance);
  useSeenMail(inbox.inboxes, glance.contexts, shared.settings.notify);
  const spam = useSpam(accounts, shared.settings.checkSpam, start.spam);
  const [checkedAt, setCheckedAt] = useState(start.checkedAt);
  useEffect(() => subscribeCheckedAt(setCheckedAt), []);
  const snoozed = shared.snoozed;
  const liveAccounts = useRef(accounts);
  liveAccounts.current = accounts;
  const sendDelay = useRef(shared.settings.sendDelay);
  sendDelay.current = shared.settings.sendDelay;
  const { notices: unsent, forget: forgetUnsentFor } = useUnsent(accounts);
  const signatures = useSignatures(accounts);
  const liveSignatures = useRef(signatures);
  liveSignatures.current = signatures;

  const accountIds = new Set(accounts.map((a) => a.id));
  const decorate = (m: Message): Message => {
    const id = messageKey(m);
    const body = mail.bodies[id];
    return {
      ...m, id,
      automated: isAutomated(m.from.email),
      body: body?.paragraphs,
      bodyTruncated: body?.truncated,
      pictured: body?.pictured,
      attachments: body?.attachments,
      starred: mail.stars[id] ?? m.starred,
      unread: m.unread !== false && !mail.hidden[id],
    };
  };
  const messages = inboxMessages.filter((m) => !isSnoozed(snoozed, m.accountId, m.id) && !gone[messageKey(m)]).map(decorate);
  // Mail starred here since Starred last loaded joins the list without waiting for Gmail.
  const starredIds = new Set(starredList.messages?.map(messageKey));
  const starredExtra = messages.filter((m) => m.starred && !starredIds.has(m.id));
  const starred = starredList.messages
    ? [...starredList.messages.map(decorate), ...starredExtra].filter((m) => accountIds.has(m.accountId) && !trashed[m.id]).sort((a, b) => b.receivedAt - a.receivedAt)
    : null;
  // Cleared and snoozed mail leaves the count; the same id can be both, so count each message once.
  const unreadFor = (id: string): number => {
    const removed = (inbox.inboxes[id]?.messages ?? []).filter((m) => gone[knownKey(id, m.id)] || isSnoozed(snoozed, id, m.id)).length;
    return Math.max(0, (inbox.inboxes[id]?.total ?? 0) - removed);
  };
  const rows = accounts.map((account) => ({
    account,
    unread: unreadFor(account.id),
    people: messages.filter((m) => m.accountId === account.id && !m.automated).length,
    needs: unseenNeeds(messages.filter((m) => m.accountId === account.id), glance.contexts[account.id], glance.glanced).length,
  }));
  const total = rows.reduce((sum, row) => sum + row.unread, 0);
  const badge = badgeText(badgeCount(shared.settings, rows));

  useEffect(() => {
    chrome.action.setBadgeText({ text: badge });
    chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  }, [badge]);

  const { load, loadMore, markSeen } = inbox;
  const { fail, notify, remember } = mail.actions;
  const { mark, currentMark, markGlanced, forgetGlance } = glance;
  const loadStarred = starredList.load;
  const loadSearch = searchList.load;
  const t = useCallback((...args: Parameters<typeof i18n.t>): string => liveI18n.current.t(...args), []);
  const actions = useMemo<MailActions>(() => {
    async function notSpam(match: SpamMatch): Promise<void> {
      const again = () => void notSpam(match);
      const { id, accountId } = match;
      const reload = async () => {
        await load([accountId]);
        requestCheck();
      };
      await setSpamMatch(match, false);
      try {
        await changeSpam(id, false, accountId);
      } catch (error) {
        await setSpamMatch(match, true);
        fail(error, { what: "notSpam", again });
        return;
      }
      remember(t("status.movedToInbox"), async () => {
        await changeSpam(id, true, accountId);
        await setSpamMatch(match, true);
        await reload();
      });
      await reload();
    }
    return {
      ...mail.actions,
      reply: (message: Message, text: string, target: ReplyTarget) =>
        mail.actions.reply(message, text, liveAccounts.current.find((a) => a.id === message.accountId)?.email ?? "",
          liveSignatures.current[message.accountId] ?? "", sendDelay.current, target),
      unsubscribe: (message: Message) =>
        mail.actions.unsubscribe(message, liveAccounts.current.find((a) => a.id === message.accountId)?.email ?? ""),
      loadStarred: (force = false) => loadStarred(STARRED, STARRED_QUERY, force),
      search: (query: string) => {
        const trimmed = query.trim();
        loadSearch(trimmed || null, trimmed ? searchQuery(trimmed) : undefined);
      },
      async refresh() {
        const { arrived, failed } = await load();
        if (failed) return;
        notify(!arrived.length ? t("status.noNewMail")
          : arrived.length === 1 ? t("status.newMessageFrom", { name: arrived[0].from.name }) : t("status.newMessages", { count: arrived.length }));
      },
      retry: () => {
        load();
      },
      markSeen,
      loadMore,
      receive: () => {},
      connect() {
        updateShared("signin", () => ({ startedAt: Date.now(), error: null }));
        openPage("add-account.html");
      },
      cancelConnect: () => {
        updateShared("signin", (s) => ({ ...s, startedAt: 0 }));
      },
      addAccount: () => openPage("add-account.html"),
      reconnect: (id: string) => openPage("add-account.html?email=" + encodeURIComponent(id)),
      updateAccount: (id: string, patch: Partial<Account>) => {
        updateShared("accounts", (list) => withAccountPatch(list, id, patch));
      },
      moveAccount: (id: string, delta: number) => {
        updateShared("accounts", (list) => withAccountMoved(list, id, delta));
      },
      async removeAccount(id: string) {
        await updateShared("accounts", (list) => withoutAccount(list, id));
        await Promise.all([
          mail.actions.forgetAccount(id), forgetGlance(id), removeInbox(id), removeGlanceCache(id), removeSignature(id),
          forgetAccountToken(id), removeSpamCache(id), forgetUnsentFor(id),
          updateShared("spam", ({ [id]: _removed, ...others }) => others),
        ]);
        notify(t("status.accountRemoved"));
      },
      updateSettings: (patch: Partial<Settings>) => {
        updateShared("settings", (settings) => ({ ...settings, ...patch }));
      },
      markSender(accountId: string, sender: Sender, choice: SenderMark | null, messageId?: string) {
        if (messageId) messageId = gmailId(messageId);
        const previous = currentMark(accountId, sender);
        const name = firstName(sender);
        const save = (): void => {
          mark(accountId, sender, choice, messageId).catch((error: unknown) => fail(error, { what: "sender", again: save }));
        };
        save();
        if (!choice) {
          notify(t("status.senderReset", { name }));
          return;
        }
        remember(choice === "never" ? t("status.senderNever", { name }) : t("status.senderAlways", { name }),
          () => mark(accountId, sender, previous, messageId));
      },
      markGlanced,
      testNotification() {
        requestTestNotification();
        notify(t("status.testSent"));
      },
      notSpam,
    };
  }, [mail.actions, load, loadMore, markSeen, notify, remember, loadStarred, loadSearch, mark, currentMark, markGlanced, forgetGlance, forgetUnsentFor, fail, t]);

  const { at, behind } = checkStatus(accounts, checkedAt);
  const hasData = accounts.some((a) => inbox.inboxes[a.id]);
  return {
    source: "gmail",
    status: mailStatus(configured, shared, hasData, inbox.refreshing),
    auth: { error: shared.signin.error },
    offline: inbox.offline,
    refreshing: inbox.refreshing && hasData,
    outdated: accounts.some((a) => Date.now() - (inbox.inboxes[a.id]?.updated ?? 0) > ANSWER_FRESH_MS),
    error: inbox.error === null ? null : describeError(inbox.error, i18n),
    accounts: rows.map(({ account, unread }) => ({
      ...account, label: displayLabel(i18n, account.label), unread, status: inbox.reconnect.includes(account.id) ? "reconnect" : "ok", signature: signatures[account.id],
    })),
    messages,
    starred,
    starredLoading: starredList.loading,
    starredMore: starredList.more,
    search: searchList.key
      ? { query: searchList.key, loading: searchList.loading, more: searchList.more, results: (searchList.messages ?? []).map(decorate).filter((m) => accountIds.has(m.accountId) && !trashed[m.id]) }
      : null,
    total,
    moreIn: accounts.filter((a) => (inbox.inboxes[a.id]?.total ?? 0) > (inbox.inboxes[a.id]?.messages.length ?? 0)).map((a) => a.id),
    loadingMore: inbox.loadingMore,
    lastChecked: Math.min(...accounts.map((a) => inbox.inboxes[a.id]?.updated ?? Date.now())),
    freshIds: inbox.freshIds,
    canReceive: false,
    toast: mail.toast,
    failure: mail.failure,
    unsent,
    restoredReply: mail.restored,
    settings: shared.settings,
    glance: glance.contexts,
    glanced: glance.glanced,
    spam,
    backgroundCheck: { at, behind: behind && displayLabel(i18n, behind.label) },
    capabilities: { archive: true, snooze: true, body: true },
    actions,
  };
}
