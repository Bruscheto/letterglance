/** The prototype's sample-mail state machine. Pure, so every scenario is testable without React. */
import { ARRIVING_MESSAGES, MOCK_ACCOUNTS, initialMessages, spamMessages, withTimestamps } from "./data.ts";
import type { MockMessage, MockSpam, SampleMessage } from "./data.ts";
import { ACCOUNT_COLORS, DEFAULT_SETTINGS } from "../shared/model.ts";
import { withAccountMoved, withAccountPatch } from "../shared/store.ts";
import { createI18n } from "../i18n/index.ts";
import type { MessageKey, Translate } from "../i18n/index.ts";
import type { Account, AccountStatus, MailStatus, SenderMark, Settings, Toast } from "../shared/types.ts";

export const SCENARIOS = ["inbox", "offline", "loading", "reconnect", "spam", "caught-up", "first-run", "sign-in-error"] as const;
export type ScenarioId = typeof SCENARIOS[number];

export type MockAccount = Account & { status: AccountStatus };
type DoneKind = NonNullable<MockMessage["done"]>;

interface HistoryEntry extends Toast {
  ids: string[];
  /** How each message stood before it was cleared, so Undo can put that back. */
  before?: Record<string, MockMessage["done"]>;
  /** Stars before a star change, so Undo can put them back. */
  stars?: Record<string, boolean>;
  /** A reply still waiting to be sent: Undo cancels it. */
  reply?: boolean;
  /** A sender choice, with the choice it replaced, so Undo can put that back. */
  /** A message moved out of spam, so Undo can put it back. */
  spam?: MockSpam;
  sender?: { accountId: string; email: string; previous: SenderMark | null };
}

/** Sender choices per account and address, standing in for the hidden Gmail labels. */
export type MockMarks = Record<string, Record<string, SenderMark>>;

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
  /** Shown in the interface language by the mail source. */
  authError: MessageKey | null;
  marks: MockMarks;
  spam: MockSpam[];
  glanced: string[];
}

export type MockAction =
  | { type: "reset"; scenario: ScenarioId }
  | { type: "status"; status: MailStatus }
  | { type: "connecting" }
  | { type: "cancel-connect" }
  | { type: "connected" }
  | { type: "refresh-start" }
  | { type: "refresh-done" }
  | { type: "receive" }
  | { type: "seen"; id: string }
  | { type: "online" }
  | { type: "done"; ids: string[]; kind: DoneKind; label: string }
  | { type: "star"; ids: string[]; starred: boolean; label: string }
  | { type: "reply-pending"; key: number; holdMs: number; label: string }
  | { type: "reply-sent"; key: number; id: string }
  | { type: "undo" }
  | { type: "dismiss-toast" }
  | { type: "toast"; label: string }
  | { type: "add-account" }
  | { type: "reconnected"; id: string }
  | { type: "update-account"; id: string; patch: Partial<Account> }
  | { type: "move-account"; id: string; delta: number }
  | { type: "remove-account"; id: string }
  | { type: "settings"; patch: Partial<Settings> }
  | { type: "mark-sender"; accountId: string; email: string; mark: SenderMark | null; label: string }
  | { type: "not-spam"; id: string }
  | { type: "glanced"; ids: string[] };

const MINUTE = 60_000;

let toastKey = 0;
const info = (label: string): Toast => ({ key: ++toastKey, label, info: true });
/** Toasts the sample mail writes itself, in the language the prototype's settings choose. */
const textFor = (state: MockState): Translate => createI18n(state.settings.interfaceLanguage).t;
export const nextToastKey = (): number => ++toastKey;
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
    authError: null,
    marks: {},
    spam: [],
    glanced: [],
  };
  switch (scenario) {
    case "first-run":
      return { ...base, status: "onboarding", accounts: [], settings: { ...DEFAULT_SETTINGS } };
    case "sign-in-error":
      return { ...base, status: "onboarding", accounts: [], settings: { ...DEFAULT_SETTINGS }, authError: "errors.authDenied" };
    case "spam":
      return { ...base, spam: spamMessages() };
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

function withLanguage(state: MockState, interfaceLanguage: Settings["interfaceLanguage"]): MockState {
  return { ...state, settings: { ...state.settings, interfaceLanguage } };
}

function setDone(messages: MockMessage[], ids: string[], done: MockMessage["done"]): MockMessage[] {
  return messages.map((m) => (ids.includes(m.id) ? { ...m, done } : m));
}

function withMark(marks: MockMarks, accountId: string, email: string, mark: SenderMark | null): MockMarks {
  const { [email]: _old, ...rest } = marks[accountId] ?? {};
  return { ...marks, [accountId]: mark ? { ...rest, [email]: mark } : rest };
}

function receive(state: MockState, manual: boolean): MockState {
  if (state.offline) return { ...state, refreshing: false };
  const checked = { ...state, refreshing: false, lastChecked: Date.now() };
  const next = state.arriving.find((m) => state.accounts.some((a) => a.id === m.accountId));
  const t = textFor(state);
  if (!next) return manual ? { ...checked, toast: info(t("status.noNewMail")) } : checked;
  return {
    ...checked,
    arriving: state.arriving.filter((m) => m !== next),
    messages: [...withTimestamps([next]), ...state.messages],
    freshIds: [...state.freshIds, next.id],
    toast: state.toast && !state.toast.info ? state.toast : info(t("status.newMessageFrom", { name: next.from.name })),
  };
}

export function reducer(state: MockState, action: MockAction): MockState {
  switch (action.type) {
    case "reset":
      // Mail seen in the open popup stays seen, and the chosen language stays; the popup remounts before this runs.
      return withLanguage({ ...build(action.scenario), glanced: state.glanced }, state.settings.interfaceLanguage);
    case "status":
      return { ...state, status: action.status };
    case "connecting":
      return { ...state, status: "connecting", authError: null };
    case "cancel-connect":
      return { ...state, status: "onboarding" };
    case "connected": {
      const account = MOCK_ACCOUNTS.find((a) => a.id === "personal") ?? MOCK_ACCOUNTS[0];
      return { ...state, status: "ready", accounts: [connectedAccount(account)], lastChecked: Date.now(), toast: info(textFor(state)("status.connected", { email: account.email })) };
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
      const before = Object.fromEntries(state.messages.filter((m) => action.ids.includes(m.id)).map((m) => [m.id, m.done]));
      const entry: HistoryEntry = { key: ++toastKey, ids: action.ids, label: action.label, before };
      return { ...state, messages: setDone(state.messages, action.ids, action.kind), history: [...state.history, entry], toast: entry };
    }
    case "star": {
      const stars = Object.fromEntries(state.messages.filter((m) => action.ids.includes(m.id)).map((m) => [m.id, Boolean(m.starred)]));
      const entry: HistoryEntry = { key: ++toastKey, ids: action.ids, label: action.label, stars };
      const messages = state.messages.map((m) => (action.ids.includes(m.id) ? { ...m, starred: action.starred } : m));
      return { ...state, messages, history: [...state.history, entry], toast: entry };
    }
    case "reply-pending": {
      const entry: HistoryEntry = { key: action.key, ids: [], label: action.label, reply: true, holdMs: action.holdMs };
      return { ...state, history: [...state.history, entry], toast: entry };
    }
    case "reply-sent":
      return { ...state, messages: state.messages.map((m) => (m.id === action.id && m.done === null ? { ...m, done: "read" } : m)),
        history: state.history.filter((h) => h.key !== action.key), toast: info(textFor(state)("status.replySent")) };
    case "undo": {
      const last = state.history.at(-1);
      if (!last) return state;
      const history = state.history.slice(0, -1);
      if (last.reply) return { ...state, history, toast: null };
      if (last.sender) {
        const { accountId, email, previous } = last.sender;
        return { ...state, marks: withMark(state.marks, accountId, email, previous), history, toast: null };
      }
      if (last.spam) {
        const { spam } = last;
        return { ...state, spam: [...state.spam, spam], messages: state.messages.filter((m) => m.id !== spam.message.id), history, toast: null };
      }
      const { stars, before = {} } = last;
      const messages = stars
        ? state.messages.map((m) => (m.id in stars ? { ...m, starred: stars[m.id] } : m))
        : state.messages.map((m) => (m.id in before ? { ...m, done: before[m.id] } : m));
      return { ...state, messages, history, toast: null };
    }
    case "dismiss-toast":
      return { ...state, toast: null };
    case "toast":
      return { ...state, toast: info(action.label) };
    case "add-account": {
      const extras: Account[] = ["Research & Correspondence", "Studio North", "Alumni"].map((label, i) => ({
        id: "extra" + i, label, email: "sample" + i + "@example.com", color: ACCOUNT_COLORS[(i + 3) % ACCOUNT_COLORS.length], badge: true, notify: true,
      }));
      const next = [...MOCK_ACCOUNTS, ...extras].find((a) => !state.accounts.some((b) => b.id === a.id));
      return next ? { ...state, accounts: [...state.accounts, connectedAccount(next)] } : state;
    }
    case "reconnected":
      return { ...state, accounts: state.accounts.map((a) => (a.id === action.id ? { ...a, status: "ok" } : a)) };
    case "update-account":
      return { ...state, accounts: withAccountPatch(state.accounts, action.id, action.patch) as MockAccount[] };
    case "move-account":
      return { ...state, accounts: withAccountMoved(state.accounts, action.id, action.delta) as MockAccount[] };
    case "remove-account": {
      const accounts = state.accounts.filter((a) => a.id !== action.id);
      return { ...state, accounts, status: accounts.length ? state.status : "onboarding" };
    }
    case "settings":
      return { ...state, settings: { ...state.settings, ...action.patch } };
    case "mark-sender": {
      const previous = state.marks[action.accountId]?.[action.email] ?? null;
      const marks = withMark(state.marks, action.accountId, action.email, action.mark);
      if (!action.mark) return { ...state, marks, toast: info(action.label) };
      const entry: HistoryEntry = { key: ++toastKey, ids: [], label: action.label, sender: { accountId: action.accountId, email: action.email, previous } };
      return { ...state, marks, history: [...state.history, entry], toast: entry };
    }
    case "not-spam": {
      const spam = state.spam.find((s) => s.match.id === action.id);
      if (!spam) return state;
      const entry: HistoryEntry = { key: ++toastKey, ids: [], label: textFor(state)("status.movedToInbox"), spam };
      return { ...state, spam: state.spam.filter((s) => s !== spam), messages: [spam.message, ...state.messages], history: [...state.history, entry], toast: entry };
    }
    case "glanced":
      return { ...state, glanced: [...new Set([...state.glanced, ...action.ids])] };
  }
}
