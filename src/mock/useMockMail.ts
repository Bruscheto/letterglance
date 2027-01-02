import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { round } from "./round.ts";
import { nextToastKey, reducer } from "./reducer.ts";
import type { MockAction, MockState, ScenarioId } from "./reducer.ts";
import { MOCK_CORRESPONDENTS, MOCK_SIGNATURES } from "./data.ts";
import type { MockMessage } from "./data.ts";
import { firstName, senderKey } from "../shared/glance.ts";
import { matchesQuery } from "../shared/model.ts";
import { ReplyCancelledError } from "../shared/errors.ts";
import { everyone } from "../shared/recipients.ts";
import { snoozeTime } from "../shared/time.ts";
import { createI18n } from "../i18n/index.ts";
import type { GlanceContext, MailActions, MailSource, Message, SearchState, Settings } from "../shared/types.ts";

const LATENCY_MS = 900;
const LOADING_MS = 1800;
const SIGNIN_MS = 2600;
const PICKER_MS = 1200;


const toMessage = ({ done, ...m }: MockMessage): Message => ({
  ...m,
  unread: done === null,
  attachment: Boolean(m.attachment),
  attachments: m.attachment ? [{ name: m.attachment }] : undefined,
});

/** The sample user knows their correspondents and nobody else; every sender is already looked up. */
function mockGlance(account: { id: string; email: string }, messages: MockMessage[], marks: Record<string, string>): GlanceContext {
  const senders = [...new Set(messages.filter((m) => m.accountId === account.id).map((m) => senderKey(m.from)))];
  const known = Object.fromEntries(senders.map((address) => [address, MOCK_CORRESPONDENTS.includes(address)]));
  const marked = (mark: string) => Object.keys(marks).filter((address) => marks[address] === mark);
  return {
    self: [account.email.toLowerCase()],
    sent: known,
    exclusionsReady: true,
    starred: Object.fromEntries(senders.map((address) => [address, false])),
    always: marked("always"),
    never: marked("never"),
  };
}

/** Sample mail for the web prototype, with simulated latency so loading and sign-in states are visible. */
export function useMockMail(scenario: ScenarioId, count: number, settings: Partial<Settings>): MailSource {
  const [state, dispatch] = useReducer(reducer, scenario, (s) => round(s, count, settings));
  const [search, setSearch] = useState<{ query: string; loading: boolean; ids: string[] } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const replies = useRef(new Map<number, () => void>());
  const live = useRef<MockState>(state);
  live.current = state;

  const later = useCallback((step: () => void, ms = LATENCY_MS) => {
    timers.current.push(setTimeout(step, ms));
  }, []);
  const cancelPending = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  // Session remounts on reset, so the selected count and preferences stay together.
  useEffect(() => {
    if (scenario === "loading") later(() => dispatch({ type: "status", status: "ready" }), LOADING_MS);
    return cancelPending;
  }, [scenario, later, cancelPending]);

  const actions = useMemo<MailActions>(() => {
    const send = (action: MockAction) => dispatch(action);
    const i18n = () => createI18n(live.current.settings.interfaceLanguage);
    const t: ReturnType<typeof i18n>["t"] = (key, params) => i18n().t(key, params);
    const afterPicker = (...steps: MockAction[]) => {
      send({ type: "toast", label: t("status.openingSignin") });
      later(() => steps.forEach(send), PICKER_MS);
    };
    return {
      connect() {
        cancelPending();
        send({ type: "connecting" });
        later(() => send({ type: "connected" }), SIGNIN_MS);
      },
      cancelConnect() {
        cancelPending();
        send({ type: "cancel-connect" });
      },
      refresh() {
        send({ type: "refresh-start" });
        later(() => send({ type: "refresh-done" }));
      },
      retry() {
        send({ type: "refresh-start" });
        later(() => send({ type: "online" }));
      },
      markRead: (ids) => send({ type: "done", ids, kind: "read", label: t("status.markedRead", { count: ids.length }) }),
      archive: (ids) => send({ type: "done", ids, kind: "archived", label: t("status.archived", { count: ids.length }) }),
      trash: (messages) => send({ type: "done", ids: messages.map((m) => m.id), kind: "trashed", label: t("status.trashed", { count: messages.length }) }),
      snooze: (ids, until) => send({ type: "done", ids, kind: "snoozed", label: t("status.snoozedUntil", { time: snoozeTime(i18n(), until) }) }),
      setStarred: (ids, starred) => send({ type: "star", ids, starred, label: t(starred ? "status.starred" : "status.starRemoved", { count: ids.length }) }),
      reply: (message, _text, target) => new Promise<void>((resolve, reject) => {
        const key = nextToastKey();
        const delayMs = live.current.settings.sendDelay * 1000;
        if (!delayMs) {
          send({ type: "reply-sent", key, id: message.id });
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          replies.current.delete(key);
          send({ type: "reply-sent", key, id: message.id });
          resolve();
        }, delayMs);
        replies.current.set(key, () => {
          clearTimeout(timer);
          replies.current.delete(key);
          reject(new ReplyCancelledError());
        });
        send({ type: "reply-pending", key, holdMs: delayMs,
          label: target.all ? t("status.sendingReplyAll", { count: everyone(target).length }) : t("status.sendingReply") });
      }),
      unsubscribe: async () => send({ type: "toast", label: t("status.unsubscribeSent") }),
      loadStarred: () => {},
      search(query) {
        const trimmed = query.trim();
        if (!trimmed) {
          setSearch(null);
          return;
        }
        setSearch({ query: trimmed, loading: true, ids: [] });
        // Sample mail stands in for all of Gmail: read, archived and snoozed mail match too.
        later(() => setSearch((current) => (current?.query !== trimmed ? current : {
          query: trimmed,
          loading: false,
          ids: live.current.messages.filter((m) => matchesQuery(m, trimmed)).map((m) => m.id),
        })));
      },
      undo() {
        const last = live.current.history.at(-1);
        if (last?.reply) replies.current.get(last.key)?.();
        send({ type: "undo" });
      },
      dismissToast: () => send({ type: "dismiss-toast" }),
      markSeen: (id) => send({ type: "seen", id }),
      receive: () => send({ type: "receive" }),
      addAccount: () => afterPicker({ type: "add-account" }, { type: "toast", label: t("status.accountConnected") }),
      reconnect: (id) => afterPicker({ type: "reconnected", id }, { type: "toast", label: t("status.signedInAgain") }),
      updateAccount: (id, patch) => send({ type: "update-account", id, patch }),
      moveAccount: (id, delta) => send({ type: "move-account", id, delta }),
      removeAccount(id) {
        send({ type: "remove-account", id });
        send({ type: "toast", label: t("status.accountRemoved") });
      },
      updateSettings: (patch) => send({ type: "settings", patch }),
      loadMore: async () => 0,
      markSender(accountId, sender, mark) {
        const name = firstName(sender);
        const label = t(!mark ? "status.senderReset" : mark === "never" ? "status.senderNever" : "status.senderAlways", { name });
        send({ type: "mark-sender", accountId, email: senderKey(sender), mark, label });
      },
      testNotification: () => send({ type: "toast", label: t("status.testSent") }),
      notSpam: (match) => send({ type: "not-spam", id: match.id }),
      markGlanced: (ids) => {
        if (ids.some((id) => !live.current.glanced.includes(id))) send({ type: "glanced", ids });
      },
    };
  }, [later, cancelPending]);

  const accountIds = new Set(state.accounts.map((a) => a.id));
  const listed = state.messages.filter((m) => accountIds.has(m.accountId) && m.done !== "trashed");
  const messages = listed.filter((m) => m.done === null).map(toMessage);
  const unreadIn = (id: string) => messages.filter((m) => m.accountId === id).length;
  const glance = Object.fromEntries(state.accounts.map((account) => [account.id, mockGlance(account, state.messages, state.marks[account.id] ?? {})]));

  return {
    source: "mock",
    status: state.status,
    auth: { error: state.authError && createI18n(state.settings.interfaceLanguage).t(state.authError) },
    offline: state.offline,
    refreshing: state.refreshing,
    outdated: false,
    error: null,
    accounts: state.accounts.map((a) => ({ ...a, unread: unreadIn(a.id), signature: MOCK_SIGNATURES[a.id] })),
    messages,
    // Every sample message ever starred, so one unstarred in Starred still opens with its current state.
    starred: listed.filter((m) => m.starred !== undefined).map(toMessage),
    starredLoading: false,
    starredMore: [],
    search: search && {
      query: search.query,
      loading: search.loading,
      more: [],
      results: listed.filter((m) => search.ids.includes(m.id)).map(toMessage).sort((a, b) => b.receivedAt - a.receivedAt),
    } satisfies SearchState,
    total: messages.length,
    moreIn: [],
    loadingMore: false,
    lastChecked: state.lastChecked,
    freshIds: state.freshIds,
    canReceive: state.status === "ready" && !state.offline && state.arriving.some((m) => accountIds.has(m.accountId)),
    toast: state.toast,
    settings: state.settings,
    glance,
    glanced: state.glanced,
    backgroundCheck: { at: state.lastChecked, behind: null },
    spam: state.settings.checkSpam
      ? state.spam.map((s) => s.match).filter((m) => accountIds.has(m.accountId)).sort((a, b) => b.receivedAt - a.receivedAt)
      : [],
    capabilities: { archive: true, snooze: true, body: true },
    actions,
  };
}
