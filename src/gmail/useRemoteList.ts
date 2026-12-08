import { useCallback, useRef, useState } from "react";
import { RECONNECT_MESSAGE } from "./auth.ts";
import { knownKey, loadList } from "./client.ts";
import type { ListQuery, LoadedMessage } from "./client.ts";
import type { ListSnapshot } from "../shared/store.ts";
import type { Account, Message } from "../shared/types.ts";

export interface RemoteList {
  /** What was asked for (a search query, or "starred"); null when nothing is loaded. */
  key: string | null;
  messages: LoadedMessage[] | null;
  loading: boolean;
  /** `force` reloads even when the last answer for this key is still fresh. */
  load: (key: string | null, query?: ListQuery, force?: boolean) => void;
}

interface RemoteListOptions {
  /** An answer this recent is shown without asking Gmail again. */
  freshMs: number;
  /** A saved answer to show before the first load (Starred from the last popup). */
  initial?: { key: string; snapshot: ListSnapshot } | null;
  onLoaded?: (key: string, snapshot: ListSnapshot) => void;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

/**
 * Mail outside the unread inbox (Starred, search results) from every account, newest first. Each key's last answer
 * shows at once while a newer one loads; asking for another key cancels the requests still running for the last.
 */
export function useRemoteList(accounts: Account[], inbox: Message[], onError: (message: string) => void, options: RemoteListOptions): RemoteList {
  const { initial } = options;
  const [key, setKey] = useState<string | null>(initial?.key ?? null);
  const [messages, setMessages] = useState<LoadedMessage[] | null>((initial?.snapshot.messages as LoadedMessage[] | undefined) ?? null);
  const [loading, setLoading] = useState(false);
  const answers = useRef(new Map<string, { messages: LoadedMessage[]; updated: number }>(
    initial ? [[initial.key, { messages: initial.snapshot.messages as LoadedMessage[], updated: initial.snapshot.updated }]] : [],
  ));
  /** Every message this list has fetched, so a later load only asks Gmail for details it has never seen. */
  const seen = useRef(new Map<string, Message>(initial?.snapshot.messages.map((m) => [knownKey(m.accountId, m.id), m]) ?? []));
  const running = useRef<AbortController | null>(null);
  const live = useRef({ accounts, inbox, onError, options });
  live.current = { accounts, inbox, onError, options };

  const load = useCallback((next: string | null, query?: ListQuery, force = false) => {
    running.current?.abort();
    running.current = null;
    setKey(next);
    const cached = next === null ? undefined : answers.current.get(next);
    setMessages(cached?.messages ?? null);
    if (next === null || !query || (cached && !force && Date.now() - cached.updated < live.current.options.freshMs)) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    setLoading(true);
    const { accounts: list, inbox: inboxMessages } = live.current;
    const known = new Map([...seen.current, ...inboxMessages.map((m) => [knownKey(m.accountId, m.id), m] as const)]);
    Promise.allSettled(list.map((a) => loadList(query, a.id, known, undefined, controller.signal))).then((results) => {
      if (controller.signal.aborted) return;
      running.current = null;
      const failure = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failure && navigator.onLine && errorMessage(failure.reason) !== RECONNECT_MESSAGE) live.current.onError(errorMessage(failure.reason));
      const loaded = results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).sort((a, b) => b.receivedAt - a.receivedAt);
      loaded.forEach((m) => seen.current.set(knownKey(m.accountId, m.id), m));
      const snapshot = { messages: loaded, updated: Date.now() };
      // A load where every account failed keeps the last answer on screen instead of an empty list.
      if (failure && !loaded.length && cached) {
        setLoading(false);
        return;
      }
      answers.current.set(next, snapshot);
      setMessages(loaded);
      setLoading(false);
      live.current.options.onLoaded?.(next, snapshot);
    });
  }, []);

  return { key, messages, loading, load };
}
