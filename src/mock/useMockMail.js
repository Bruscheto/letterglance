import { useEffect, useMemo, useReducer, useRef } from "react";
import { DEFAULT_SETTINGS, snoozeUntil } from "../popup/model.js";
import { snoozeTime } from "../popup/time.js";
import { ARRIVING_MESSAGES, MOCK_ACCOUNTS, initialMessages, withTimestamps } from "./data.js";

export const SCENARIOS = [
  { id: "first-run", label: "First run", hint: "Before Gmail is connected" },
  { id: "sign-in-error", label: "Sign-in failed", hint: "Gmail access wasn't granted" },
  { id: "inbox", label: "Inbox", hint: "Three accounts with unread mail" },
  { id: "loading", label: "Loading", hint: "Opening while mail loads" },
  { id: "caught-up", label: "Caught up", hint: "Nothing left to read" },
  { id: "reconnect", label: "Needs sign-in", hint: "One account is signed out" },
  { id: "offline", label: "Offline", hint: "No connection, showing saved mail" },
];

const LATENCY = 900;
const PROFILE = { name: "Alex Rivera", email: "alex.rivera@gmail.com" };
const CONNECT_AS = { profile: "personal", other: "work" };
const AUTH_ERROR = "Google didn't give Letterglance access to Gmail. Choose an account again and select Allow when Google asks.";
let undoKey = 0;

function build(scenario) {
  const now = Date.now();
  const messages = initialMessages();
  const base = {
    status: "ready",
    offline: false,
    refreshing: false,
    accounts: MOCK_ACCOUNTS.map((account) => ({ ...account, status: "ok", badge: true, notify: true })),
    messages,
    history: [],
    toast: null,
    lastChecked: now - 2 * 60_000,
    settings: { ...DEFAULT_SETTINGS, seenHint: true },
    arriving: ARRIVING_MESSAGES,
    freshIds: [],
    authChoice: null,
    authError: null,
  };
  switch (scenario) {
    case "first-run":
      return { ...base, status: "onboarding", accounts: [], settings: { ...DEFAULT_SETTINGS } };
    case "sign-in-error":
      return { ...base, status: "onboarding", accounts: [], settings: { ...DEFAULT_SETTINGS }, authChoice: "profile", authError: AUTH_ERROR };
    case "loading":
      return { ...base, status: "loading" };
    case "caught-up":
      return { ...base, lastChecked: now, messages: messages.map((m) => ({ ...m, done: "read" })) };
    case "reconnect":
      return {
        ...base,
        accounts: base.accounts.map((a) => (a.id === "shop" ? { ...a, status: "reconnect" } : a)),
      };
    case "offline":
      return { ...base, offline: true, lastChecked: now - 47 * 60_000 };
    default:
      return base;
  }
}

function setDone(messages, ids, done) {
  return messages.map((m) => (ids.includes(m.id) ? { ...m, done } : m));
}

function reducer(state, action) {
  switch (action.type) {
    case "reset":
      return build(action.scenario);
    case "status":
      return { ...state, status: action.status };
    case "connecting":
      return { ...state, status: "connecting", authChoice: action.choice, authError: null };
    case "cancel-connect":
      return { ...state, status: "onboarding" };
    case "connected": {
      const account = MOCK_ACCOUNTS.find((a) => a.id === CONNECT_AS[state.authChoice]) ?? MOCK_ACCOUNTS[0];
      return {
        ...state,
        status: "ready",
        accounts: [{ ...account, status: "ok", badge: true, notify: true }],
        lastChecked: Date.now(),
        toast: { key: ++undoKey, label: `Connected ${account.email}`, info: true },
      };
    }
    case "refresh-start":
      return { ...state, refreshing: true };
    case "refresh-done":
    case "receive": {
      if (state.offline) return { ...state, refreshing: false };
      const next = state.arriving.find((m) => state.accounts.some((a) => a.id === m.accountId));
      const checked = { ...state, refreshing: false, lastChecked: Date.now() };
      if (!next) {
        return action.type === "refresh-done" ? { ...checked, toast: { key: ++undoKey, label: "No new mail", info: true } } : checked;
      }
      return {
        ...checked,
        arriving: state.arriving.filter((m) => m !== next),
        messages: [...withTimestamps([next]), ...state.messages],
        freshIds: [...state.freshIds, next.id],
        toast: { key: ++undoKey, label: `New message from ${next.from.name}`, info: true },
      };
    }
    case "seen":
      return { ...state, freshIds: state.freshIds.filter((id) => id !== action.id) };
    case "online":
      return { ...state, offline: false, refreshing: false, lastChecked: Date.now() };
    case "done": {
      const entry = { key: ++undoKey, ids: action.ids, label: action.label };
      return {
        ...state,
        messages: setDone(state.messages, action.ids, action.kind),
        history: [...state.history, entry],
        toast: entry,
      };
    }
    case "undo": {
      const last = state.history.at(-1);
      if (!last) return state;
      return {
        ...state,
        messages: setDone(state.messages, last.ids, null),
        history: state.history.slice(0, -1),
        toast: null,
      };
    }
    case "dismiss-toast":
      return { ...state, toast: null };
    case "toast":
      return { ...state, toast: { key: ++undoKey, label: action.label, info: true } };
    case "add-account": {
      const next = MOCK_ACCOUNTS.find((a) => !state.accounts.some((b) => b.id === a.id));
      if (!next) return state;
      return { ...state, accounts: [...state.accounts, { ...next, status: "ok", badge: true, notify: true }] };
    }
    case "reconnected":
      return {
        ...state,
        accounts: state.accounts.map((a) => (a.id === action.id ? { ...a, status: "ok" } : a)),
      };
    case "update-account":
      return {
        ...state,
        accounts: state.accounts.map((a) => (a.id === action.id ? { ...a, ...action.patch } : a)),
      };
    case "move-account": {
      const from = state.accounts.findIndex((a) => a.id === action.id);
      const to = from + action.delta;
      if (from < 0 || to < 0 || to >= state.accounts.length) return state;
      const without = state.accounts.filter((a) => a.id !== action.id);
      return { ...state, accounts: [...without.slice(0, to), state.accounts[from], ...without.slice(to)] };
    }
    case "remove-account":
      return { ...state, accounts: state.accounts.filter((a) => a.id !== action.id) };
    case "settings":
      return { ...state, settings: { ...state.settings, ...action.patch } };
    default:
      return state;
  }
}

function plural(count, word) {
  return count === 1 ? `1 ${word}` : `${count} ${word}s`;
}

export function useMockMail(scenario) {
  const [state, dispatch] = useReducer(reducer, scenario, build);
  const timers = useRef([]);

  const later = (fn, ms = LATENCY) => {
    timers.current = [...timers.current, setTimeout(fn, ms)];
  };

  useEffect(() => {
    dispatch({ type: "reset", scenario });
    if (scenario === "loading") later(() => dispatch({ type: "status", status: "ready" }), 1800);
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  }, [scenario]);

  const actions = useMemo(
    () => ({
      connect(choice = "profile") {
        timers.current.forEach(clearTimeout);
        dispatch({ type: "connecting", choice });
        later(() => dispatch({ type: "connected" }), 2600);
      },
      cancelConnect() {
        timers.current.forEach(clearTimeout);
        dispatch({ type: "cancel-connect" });
      },
      refresh() {
        dispatch({ type: "refresh-start" });
        later(() => dispatch({ type: "refresh-done" }));
      },
      retry() {
        dispatch({ type: "refresh-start" });
        later(() => dispatch({ type: "online" }));
      },
      markRead(ids) {
        dispatch({ type: "done", ids, kind: "read", label: ids.length > 1 ? `${plural(ids.length, "message")} marked as read` : "Marked as read" });
      },
      archive(ids) {
        dispatch({ type: "done", ids, kind: "archived", label: ids.length > 1 ? `${plural(ids.length, "message")} archived` : "Archived" });
      },
      snooze(ids, optionId) {
        dispatch({ type: "done", ids, kind: "snoozed", label: `Snoozed until ${snoozeTime(snoozeUntil(optionId))}` });
      },
      undo: () => dispatch({ type: "undo" }),
      dismissToast: () => dispatch({ type: "dismiss-toast" }),
      addAccount() {
        dispatch({ type: "toast", label: "Opening Google sign-in…" });
        later(() => {
          dispatch({ type: "add-account" });
          dispatch({ type: "toast", label: "Account connected" });
        }, 1200);
      },
      reconnect(id) {
        dispatch({ type: "toast", label: "Opening Google sign-in…" });
        later(() => {
          dispatch({ type: "reconnected", id });
          dispatch({ type: "toast", label: "Signed in again" });
        });
      },
      receive: () => dispatch({ type: "receive" }),
      markSeen: (id) => dispatch({ type: "seen", id }),
      moveAccount: (id, delta) => dispatch({ type: "move-account", id, delta }),
      updateAccount: (id, patch) => dispatch({ type: "update-account", id, patch }),
      removeAccount(id) {
        dispatch({ type: "remove-account", id });
        dispatch({ type: "toast", label: "Account removed" });
      },
      updateSettings: (patch) => dispatch({ type: "settings", patch }),
    }),
    [],
  );

  const accountIds = new Set(state.accounts.map((a) => a.id));
  const messages = state.messages.filter((m) => m.done === null && accountIds.has(m.accountId));
  const counts = Object.fromEntries(
    state.accounts.map((a) => [a.id, messages.filter((m) => m.accountId === a.id).length]),
  );

  return {
    source: "mock",
    status: state.status,
    auth: { profile: PROFILE, choice: state.authChoice, error: state.authError },
    offline: state.offline,
    refreshing: state.refreshing,
    error: null,
    accounts: state.accounts.map((a) => ({ ...a, unread: counts[a.id] ?? 0 })),
    messages,
    total: messages.length,
    hasMore: false,
    lastChecked: state.lastChecked,
    freshIds: state.freshIds,
    canReceive: state.status === "ready" && !state.offline && state.arriving.some((m) => accountIds.has(m.accountId)),
    toast: state.toast,
    settings: state.settings,
    capabilities: { archive: true, snooze: true, body: true, removePrimary: true },
    actions,
  };
}
