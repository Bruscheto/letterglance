import { useEffect, useMemo, useReducer, useRef } from "react";
import { build, reducer } from "./reducer.ts";
import type { MockAction, ScenarioId } from "./reducer.ts";
import { snoozeUntil } from "../shared/model.ts";
import { snoozeTime } from "../shared/time.ts";
import type { MailActions, MailSource, SigninChoice } from "../shared/types.ts";

const LATENCY_MS = 900;
const LOADING_MS = 1800;
const SIGNIN_MS = 2600;
const PICKER_MS = 1200;

const cleared = (count: number, done: string): string => (count > 1 ? `${count} messages ${done.toLowerCase()}` : done);

/** Sample mail for the web prototype, with simulated latency so loading and sign-in states are visible. */
export function useMockMail(scenario: ScenarioId): MailSource {
  const [state, dispatch] = useReducer(reducer, scenario, (s) => build(s));
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const later = (step: () => void, ms = LATENCY_MS) => {
    timers.current = [...timers.current, setTimeout(step, ms)];
  };
  const cancelPending = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  useEffect(() => {
    dispatch({ type: "reset", scenario });
    if (scenario === "loading") later(() => dispatch({ type: "status", status: "ready" }), LOADING_MS);
    return cancelPending;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- timers live in a ref
  }, [scenario]);

  const actions = useMemo<MailActions>(() => {
    const send = (action: MockAction) => dispatch(action);
    const afterPicker = (...steps: MockAction[]) => {
      send({ type: "toast", label: "Opening Google sign-in…" });
      later(() => steps.forEach(send), PICKER_MS);
    };
    return {
      connect(choice: SigninChoice = "profile") {
        cancelPending();
        send({ type: "connecting", choice });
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
      markRead: (ids) => send({ type: "done", ids, kind: "read", label: cleared(ids.length, "Marked as read") }),
      archive: (ids) => send({ type: "done", ids, kind: "archived", label: cleared(ids.length, "Archived") }),
      snooze: (ids, optionId) => send({ type: "done", ids, kind: "snoozed", label: `Snoozed until ${snoozeTime(snoozeUntil(optionId))}` }),
      undo: () => send({ type: "undo" }),
      dismissToast: () => send({ type: "dismiss-toast" }),
      markSeen: (id) => send({ type: "seen", id }),
      receive: () => send({ type: "receive" }),
      addAccount: () => afterPicker({ type: "add-account" }, { type: "toast", label: "Account connected" }),
      reconnect: (id) => afterPicker({ type: "reconnected", id }, { type: "toast", label: "Signed in again" }),
      updateAccount: (id, patch) => send({ type: "update-account", id, patch }),
      moveAccount: (id, delta) => send({ type: "move-account", id, delta }),
      removeAccount(id) {
        send({ type: "remove-account", id });
        send({ type: "toast", label: "Account removed" });
      },
      updateSettings: (patch) => send({ type: "settings", patch }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dispatch and the timer ref are stable
  }, []);

  const accountIds = new Set(state.accounts.map((a) => a.id));
  const messages = state.messages.filter((m) => m.done === null && accountIds.has(m.accountId));
  const unreadIn = (id: string) => messages.filter((m) => m.accountId === id).length;

  return {
    source: "mock",
    status: state.status,
    auth: { choice: state.authChoice, error: state.authError },
    offline: state.offline,
    refreshing: state.refreshing,
    error: null,
    accounts: state.accounts.map((a) => ({ ...a, unread: unreadIn(a.id) })),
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
