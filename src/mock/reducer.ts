/** The prototype's sample-mail state machine. Pure, so every scenario is testable without React. */
import { ARRIVING_MESSAGES, MOCK_ACCOUNTS, initialMessages, withTimestamps } from "./data.ts";
import type { MockMessage, SampleMessage } from "./data.ts";
import { DEFAULT_SETTINGS } from "../shared/model.ts";
import { withAccountMoved, withAccountPatch } from "../shared/store.ts";
import type { Account, AccountStatus, MailStatus, Settings, SigninChoice, Toast } from "../shared/types.ts";

export type ScenarioId = "first-run" | "sign-in-error" | "inbox" | "loading" | "caught-up" | "reconnect" | "offline";

export const SCENARIOS: readonly { id: ScenarioId; label: string; hint: string }[] = [
  { id: "first-run", label: "First run", hint: "Before Gmail is connected" },
  { id: "sign-in-error", label: "Sign-in failed", hint: "Gmail access wasn't granted" },
  { id: "inbox", label: "Inbox", hint: "Three accounts with unread mail" },
  { id: "loading", label: "Loading", hint: "Opening while mail loads" },
  { id: "caught-up", label: "Caught up", hint: "Nothing left to read" },
  { id: "reconnect", label: "Needs sign-in", hint: "One account is signed out" },
  { id: "offline", label: "Offline", hint: "No connection, showing saved mail" },
];

export type MockAccount = Account & { status: AccountStatus };
type DoneKind = NonNullable<MockMessage["done"]>;

interface HistoryEntry extends Toast {
  ids: string[];
}

export interface MockState {
  status: MailStatus;
  offline: boolean;
  refreshing: boolean;
  accounts: MockAccount[];
  messages: MockMessage[];
  history: HistoryEntry[];
  toast: Toast | null;
  lastChecked: number;
  settings: Settings;
  arriving: SampleMessage[];
  freshIds: string[];
  authChoice: SigninChoice;
  authError: string | null;
}

export type MockAction =
  | { type: "reset"; scenario: ScenarioId }
  | { type: "status"; status: MailStatus }
  | { type: "connecting"; choice: SigninChoice }
  | { type: "cancel-connect" }
  | { type: "connected" }
  | { type: "refresh-start" }
  | { type: "refresh-done" }
  | { type: "receive" }
  | { type: "seen"; id: string }
  | { type: "online" }
  | { type: "done"; ids: string[]; kind: DoneKind; label: string }
  | { type: "undo" }
  | { type: "dismiss-toast" }
  | { type: "toast"; label: string }
  | { type: "add-account" }
  | { type: "reconnected"; id: string }
  | { type: "update-account"; id: string; patch: Partial<Account> }
  | { type: "move-account"; id: string; delta: number }
  | { type: "remove-account"; id: string }
  | { type: "settings"; patch: Partial<Settings> };

const MINUTE = 60_000;
const CONNECT_AS: Record<SigninChoice, string> = { profile: "personal", other: "work" };
export const AUTH_ERROR = "Google didn't give Letterglance access to Gmail. Choose an account again and select Allow when Google asks.";

let toastKey = 0;
const info = (label: string): Toast => ({ key: ++toastKey, label, info: true });
const connectedAccount = (account: Account): MockAccount => ({ ...account, status: "ok" });

export function build(scenario: ScenarioId, now = Date.now()): MockState {
  const messages = initialMessages();
  const base: MockState = {
    status: "ready",
    offline: false,
    refreshing: false,
    accounts: MOCK_ACCOUNTS.map(connectedAccount),
    messages,
    history: [],
    toast: null,
    lastChecked: now - 2 * MINUTE,
    settings: { ...DEFAULT_SETTINGS, seenHint: true },
    arriving: ARRIVING_MESSAGES,
    freshIds: [],
    authChoice: "profile",
    authError: null,
  };
  switch (scenario) {
    case "first-run":
      return { ...base, status: "onboarding", accounts: [], settings: { ...DEFAULT_SETTINGS } };
    case "sign-in-error":
      return { ...base, status: "onboarding", accounts: [], settings: { ...DEFAULT_SETTINGS }, authError: AUTH_ERROR };
    case "loading":
      return { ...base, status: "loading" };
    case "caught-up":
      return { ...base, lastChecked: now, messages: messages.map((m) => ({ ...m, done: "read" })) };
    case "reconnect":
      return { ...base, accounts: base.accounts.map((a) => (a.id === "shop" ? { ...a, status: "reconnect" } : a)) };
    case "offline":
      return { ...base, offline: true, lastChecked: now - 47 * MINUTE };
    default:
      return base;
  }
}

function setDone(messages: MockMessage[], ids: string[], done: MockMessage["done"]): MockMessage[] {
  return messages.map((m) => (ids.includes(m.id) ? { ...m, done } : m));
}

function receive(state: MockState, manual: boolean): MockState {
  if (state.offline) return { ...state, refreshing: false };
  const checked = { ...state, refreshing: false, lastChecked: Date.now() };
  const next = state.arriving.find((m) => state.accounts.some((a) => a.id === m.accountId));
  if (!next) return manual ? { ...checked, toast: info("No new mail") } : checked;
  return {
    ...checked,
    arriving: state.arriving.filter((m) => m !== next),
    messages: [...withTimestamps([next]), ...state.messages],
    freshIds: [...state.freshIds, next.id],
    toast: info(`New message from ${next.from.name}`),
  };
}

export function reducer(state: MockState, action: MockAction): MockState {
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
      return { ...state, status: "ready", accounts: [connectedAccount(account)], lastChecked: Date.now(), toast: info(`Connected ${account.email}`) };
    }
    case "refresh-start":
      return { ...state, refreshing: true };
    case "refresh-done":
      return receive(state, true);
    case "receive":
      return receive(state, false);
    case "seen":
      return { ...state, freshIds: state.freshIds.filter((id) => id !== action.id) };
    case "online":
      return { ...state, offline: false, refreshing: false, lastChecked: Date.now() };
    case "done": {
      const entry: HistoryEntry = { key: ++toastKey, ids: action.ids, label: action.label };
      return { ...state, messages: setDone(state.messages, action.ids, action.kind), history: [...state.history, entry], toast: entry };
    }
    case "undo": {
      const last = state.history.at(-1);
      if (!last) return state;
      return { ...state, messages: setDone(state.messages, last.ids, null), history: state.history.slice(0, -1), toast: null };
    }
    case "dismiss-toast":
      return { ...state, toast: null };
    case "toast":
      return { ...state, toast: info(action.label) };
    case "add-account": {
      const next = MOCK_ACCOUNTS.find((a) => !state.accounts.some((b) => b.id === a.id));
      return next ? { ...state, accounts: [...state.accounts, connectedAccount(next)] } : state;
    }
    case "reconnected":
      return { ...state, accounts: state.accounts.map((a) => (a.id === action.id ? { ...a, status: "ok" } : a)) };
    case "update-account":
      return { ...state, accounts: withAccountPatch(state.accounts, action.id, action.patch) as MockAccount[] };
    case "move-account":
      return { ...state, accounts: withAccountMoved(state.accounts, action.id, action.delta) as MockAccount[] };
    case "remove-account":
      return { ...state, accounts: state.accounts.filter((a) => a.id !== action.id) };
    case "settings":
      return { ...state, settings: { ...state.settings, ...action.patch } };
  }
}
