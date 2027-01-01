import { useCallback, useEffect, useRef, useState } from "react";
import { messageKey } from "../shared/messageKey.ts";
import { INBOX_PAGE_SIZE, loadInbox } from "./client.ts";
import { followInbox } from "./followInbox.ts";
import { ReconnectError } from "../shared/errors.ts";
import { readInbox, subscribeInboxes, updateShared, writeInbox } from "../shared/store.ts";
import type { InboxSnapshot } from "../shared/store.ts";
import type { Account, Message } from "../shared/types.ts";

const CACHE_MS = 86_400_000;
/** The worker refreshes snapshots every 30 seconds, plus the check itself; one this recent is shown as is when the popup opens. */
const FRESH_MS = 45_000;
/** How much older mail each scroll to the end adds. */
const LOAD_MORE_STEP = INBOX_PAGE_SIZE * 2;

export type Inboxes = Record<string, InboxSnapshot | null>;

export interface LoadResult {
  arrived: Message[];
  failed: number;
}

const needsReconnect = (error: unknown): boolean => error instanceof ReconnectError;

const isFresh = (snapshot: InboxSnapshot | null | undefined): boolean => Boolean(snapshot && Date.now() - snapshot.updated < FRESH_MS);

export async function cachedInbox(accountId: string): Promise<InboxSnapshot | null> {
  const snapshot = await readInbox(accountId);
  const fresh = snapshot && Date.now() - snapshot.updated < CACHE_MS && snapshot.messages.every((m) => m.from);
  return fresh ? snapshot : null;
}

const nothingCleared = (): boolean => false;

/**
 * Loads every account's unread mail, keeps a cached copy, follows what the worker finds while the popup is open, and
 * tracks what arrived meanwhile. `isCleared` tells mail the user cleared here, which can still be undone.
 */
export function useInboxes(accounts: Account[], enabled: boolean, initial: Inboxes, isCleared: (key: string) => boolean = nothingCleared) {
  const [inboxes, setInboxes] = useState<Inboxes>(initial);
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [refreshing, setRefreshing] = useState(() => enabled && accounts.some((a) => !isFresh(initial[a.id])));
  /** The last failure, described in the interface language when shown. */
  const [error, setError] = useState<unknown>(null);
  const [freshIds, setFreshIds] = useState<string[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  /** How many unread to list per account; grows as the user scrolls, so a refresh keeps older mail in view. */
  const limits = useRef<Record<string, number>>({});
  const live = useRef({ accounts, inboxes });
  live.current = { accounts, inboxes };

  /** Ids listed since the popup opened, so mail that comes back after Undo is not new. */
  const listed = useRef(new Map<string, Set<string>>());
  /** Shows a snapshot and returns what is new in it. */
  const publish = useCallback((accountId: string, snapshot: InboxSnapshot): Message[] => {
    const previous = live.current.inboxes[accountId];
    const before = previous?.messages ?? [];
    const seen = new Set([...(listed.current.get(accountId) ?? []), ...before.map((m) => m.id)]);
    // Older unread that comes into the list (more loaded, or newer mail read) is not new.
    const newestBefore = Math.max(-Infinity, ...before.map((m) => m.receivedAt));
    const arrived = previous ? snapshot.messages.filter((m) => m.receivedAt > newestBefore && !seen.has(m.id)) : [];
    listed.current.set(accountId, new Set([...seen, ...snapshot.messages.map((m) => m.id)]));
    live.current = { ...live.current, inboxes: { ...live.current.inboxes, [accountId]: snapshot } };
    setInboxes((prev) => ({ ...prev, [accountId]: snapshot }));
    if (arrived.length) setFreshIds((prev) => [...prev, ...arrived.map(messageKey)]);
    return arrived;
  }, []);

  // Refresh and pagination share one generation per account. Only the latest read can publish.
  const reads = useRef(new Map<string, symbol>());
  const loading = useRef(new Map<string, symbol>());
  const loadAccount = useCallback(async (accountId: string) => {
    const token = Symbol();
    reads.current.set(accountId, token);
    const current = () => reads.current.get(accountId) === token && live.current.accounts.some((a) => a.id === accountId);
    const previous = live.current.inboxes[accountId] ?? null;
    loading.current.set(accountId, token);
    const data = await loadInbox(accountId, previous, limits.current[accountId]).catch((error: unknown) => {
      if (current()) throw error;
      return null;
    }).finally(() => {
      if (loading.current.get(accountId) === token) loading.current.delete(accountId);
    });
    if (!data || !current()) return null;
    const snapshot: InboxSnapshot = { ...data, updated: Date.now() };
    // Show the mail first; saving it only matters for the next time the popup opens.
    const arrived = publish(accountId, snapshot);
    await writeInbox(accountId, snapshot);
    if (!current()) return null;
    return { accountId, snapshot, arrived, current };
  }, [publish]);

  const refreshes = useRef(0);
  const load = useCallback(async (ids?: string[]): Promise<LoadResult> => {
    const list = live.current.accounts.filter((a) => !ids || ids.includes(a.id));
    if (!list.length) return { arrived: [], failed: 0 };
    refreshes.current++;
    setRefreshing(true);
    setError(null);
    try {
      const results = await Promise.allSettled(list.map((a) => loadAccount(a.id)));
      const failures = results.flatMap((r, i) => (r.status === "rejected" ? [{ account: list[i], reason: r.reason as unknown }] : []));
      const loaded = results.flatMap((r) => (r.status === "fulfilled" && r.value?.current() ? [r.value] : []));
      const completed = new Set([...loaded.map((r) => r.accountId), ...failures.map((f) => f.account.id)]);

      setOffline(!navigator.onLine);
      setReconnect((prev) => {
        const retried = prev.filter((id) => !completed.has(id));
        return [...retried, ...failures.filter((f) => needsReconnect(f.reason)).map((f) => f.account.id)];
      });
      const other = failures.find((f) => !needsReconnect(f.reason));
      if (other && navigator.onLine) setError(other.reason);

      if (loaded.length) {
        await updateShared("signin", (s) => ({ ...s, startedAt: 0, error: null }));
      }
      return { arrived: loaded.flatMap((l) => l.current() ? l.arrived : []), failed: failures.length };
    } finally {
      if (--refreshes.current === 0) setRefreshing(false);
    }
  }, [loadAccount]);

  /** Lists the next page of older unread for these accounts. Resolves with how many messages were added. */
  const loadMore = useCallback(async (ids: string[]): Promise<number> => {
    const before = Object.fromEntries(ids.map((id) => [id, live.current.inboxes[id]?.messages.length ?? 0]));
    limits.current = { ...limits.current, ...Object.fromEntries(ids.map((id) => [id, before[id] + LOAD_MORE_STEP])) };
    setLoadingMore(true);
    const results = await Promise.allSettled(ids.map((id) => loadAccount(id)));
    setLoadingMore(false);
    const failure = results.find((r) => r.status === "rejected");
    if (failure && navigator.onLine && !needsReconnect(failure.reason)) setError(failure.reason);
    return results.reduce((sum, r, i) => sum + (r.status === "fulfilled" && r.value ? Math.max(0, r.value.snapshot.messages.length - before[ids[i]]) : 0), 0);
  }, [loadAccount]);

  // Show cached mail immediately, then load everything once accounts are known.
  const idsKey = accounts.map((a) => a.id).join("\n");
  const loadedOnce = useRef(false);
  useEffect(() => {
    const connected = new Set(idsKey.split("\n"));
    for (const id of reads.current.keys()) {
      if (!connected.has(id)) {
        reads.current.delete(id);
        delete limits.current[id];
        listed.current.delete(id);
      }
    }
    if (!enabled || !idsKey) {
      setInboxes({});
      return;
    }
    let active = true;
    const ids = idsKey.split("\n");
    Promise.all(ids.map(async (id) => [id, live.current.inboxes[id] ?? (await cachedInbox(id))] as const)).then((entries) => {
      if (!active) return;
      const cached = Object.fromEntries(entries);
      setInboxes((prev) => Object.fromEntries(ids.map((id) => [id, prev[id] ?? cached[id]])));
      // On open skip accounts the worker just checked; on later account changes only load the accounts that are new.
      const stale = ids.filter((id) => (loadedOnce.current ? !live.current.inboxes[id] : !isFresh(cached[id])));
      if (stale.length) load(stale);
      loadedOnce.current = true;
    });
    return () => {
      active = false;
    };
  }, [enabled, idsKey, load]);

  // New mail the worker finds shows up here too. A read of our own that is under way brings newer mail than that.
  useEffect(() => subscribeInboxes((accountId, incoming) => {
    if (loading.current.has(accountId) || !live.current.accounts.some((a) => a.id === accountId)) return;
    const shown = live.current.inboxes[accountId];
    // Not newer: our own snapshot, reported back.
    if (shown && incoming.updated <= shown.updated) return;
    publish(accountId, shown ? followInbox(shown, incoming, isCleared) : incoming);
    setReconnect((prev) => prev.filter((id) => id !== accountId));
    setOffline(!navigator.onLine);
  }), [publish, isCleared]);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const markSeen = useCallback((id: string) => setFreshIds((prev) => prev.filter((m) => m !== id)), []);

  return { inboxes, reconnect, offline, refreshing, loadingMore, error, setError, freshIds, markSeen, load, loadMore };
}
