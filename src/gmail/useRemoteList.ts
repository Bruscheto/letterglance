import { useCallback, useEffect, useRef, useState } from "react";
import { ReconnectError } from "../shared/errors.ts";
import { knownKey, loadList } from "./client.ts";
import type { ListQuery, LoadedMessage } from "./client.ts";
import type { ListSnapshot } from "../shared/store.ts";
import type { Account, Message } from "../shared/types.ts";

const MAX_ANSWERS = 12;

export interface RemoteList {
  /** What was asked for (a search query, or "starred"); null when nothing is loaded. */
  key: string | null;
  messages: LoadedMessage[] | null;
  /** Accounts with older mail than `messages` holds. */
  more: string[];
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

/**
 * Mail outside the unread inbox (Starred, search results) from every account, newest first. Each key's last answer
 * shows at once while a newer one loads; asking for another key cancels the requests still running for the last.
 */
export function useRemoteList(accounts: Account[], inbox: Message[], onError: (error: unknown) => void, options: RemoteListOptions): RemoteList {
  const { initial } = options;
  const [key, setKey] = useState<string | null>(initial?.key ?? null);
  const [messages, setMessages] = useState<LoadedMessage[] | null>((initial?.snapshot.messages as LoadedMessage[] | undefined) ?? null);
  const [more, setMore] = useState<string[]>(initial?.snapshot.more ?? []);
  const [loading, setLoading] = useState(false);
  const answers = useRef(new Map<string, { messages: LoadedMessage[]; more?: string[]; updated: number }>(
    initial ? [[initial.key, { messages: initial.snapshot.messages as LoadedMessage[], more: initial.snapshot.more, updated: initial.snapshot.updated }]] : [],
  ));
  const running = useRef<AbortController | null>(null);
  const live = useRef({ accounts, inbox, onError, options });
  live.current = { accounts, inbox, onError, options };

  // An answer covers the accounts that were connected when the query ran.
  const scope = accounts.map((a) => a.id).sort().join("\n");
  const previousScope = useRef(scope);
  useEffect(() => {
    if (previousScope.current !== scope) {
      previousScope.current = scope;
      answers.current.clear();
      setMessages(null);
      setMore([]);
      setLoading(false);
    }
    return () => running.current?.abort();
  }, [scope]);

  const load = useCallback((next: string | null, query?: ListQuery, force = false) => {
    running.current?.abort();
    running.current = null;
    setKey(next);
    const cached = next === null ? undefined : answers.current.get(next);
    if (cached && next !== null) {
      answers.current.delete(next);
      answers.current.set(next, cached);
    }
    setMessages(cached?.messages ?? null);
    setMore(cached?.more ?? []);
    if (!scope || next === null || !query || (cached && !force && Date.now() - cached.updated < live.current.options.freshMs)) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    setLoading(true);
    const { accounts: list, inbox: inboxMessages } = live.current;
    // Reuse metadata only from retained answers, so eviction releases the messages too.
    const known = new Map<string, Message>();
    for (const answer of answers.current.values()) {
      for (const m of answer.messages) known.set(knownKey(m.accountId, m.id), m);
    }
    for (const m of inboxMessages) known.set(knownKey(m.accountId, m.id), m);
    Promise.allSettled(list.map((a) => loadList(query, a.id, known, undefined, controller.signal))).then((results) => {
      if (controller.signal.aborted) return;
      running.current = null;
      const failure = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failure && navigator.onLine && !(failure.reason instanceof ReconnectError)) live.current.onError(failure.reason);
      const loaded = results.flatMap((r) => (r.status === "fulfilled" ? r.value.messages : [])).sort((a, b) => b.receivedAt - a.receivedAt);
      const older = list.filter((_, i) => { const r = results[i]; return r.status === "fulfilled" && r.value.more; }).map((a) => a.id);
      const snapshot = { messages: loaded, more: older, updated: Date.now() };
      // A load where every account failed keeps the last answer on screen instead of an empty list.
      if (failure && !loaded.length && cached) {
        setLoading(false);
        return;
      }
      answers.current.set(next, snapshot);
      const oldest = answers.current.keys().next().value;
      if (answers.current.size > MAX_ANSWERS && oldest !== undefined) answers.current.delete(oldest);
      setMessages(loaded);
      setMore(older);
      setLoading(false);
      live.current.options.onLoaded?.(next, snapshot);
    });
  }, [scope]);

  return { key, messages, more, loading, load };
}
