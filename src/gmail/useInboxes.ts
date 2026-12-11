import { useCallback, useEffect, useRef, useState } from "react";
import { messageKey } from "../shared/messageKey.ts";
import { INBOX_PAGE_SIZE, isAutomated, loadInbox } from "./client.ts";
import { ChromeSigninError, ReconnectError } from "../shared/errors.ts";
import { PRIMARY_ID, readInbox, readKnown, updateShared, withPrimaryEmail, writeInbox, writeKnown } from "../shared/store.ts";
import type { InboxSnapshot } from "../shared/store.ts";
import type { Account, Message } from "../shared/types.ts";

const CACHE_MS = 86_400_000;
/** The worker refreshes snapshots every minute; one this recent is shown as is when the popup opens. */
const FRESH_MS = 30_000;
/** Older mail comes in larger steps than the first page, so scrolling waits on Gmail less often. */
const LOAD_MORE_STEP = INBOX_PAGE_SIZE * 2;

export type Inboxes = Record<string, InboxSnapshot | null>;

export interface LoadResult {
  arrived: Message[];
  failed: number;
}

const needsReconnect = (error: unknown): boolean => error instanceof ReconnectError;
const needsChromeSignin = (error: unknown): boolean => error instanceof ChromeSigninError;

const isFresh = (snapshot: InboxSnapshot | null | undefined): boolean => Boolean(snapshot && Date.now() - snapshot.updated < FRESH_MS);

export async function cachedInbox(accountId: string): Promise<InboxSnapshot | null> {
  const snapshot = await readInbox(accountId);
  const fresh = snapshot && Date.now() - snapshot.updated < CACHE_MS && snapshot.messages.every((m) => m.from);
  return fresh ? snapshot : null;
}

/** Loads every account's unread mail, keeps a cached copy, and tracks what arrived since the last load. */
export function useInboxes(accounts: Account[], enabled: boolean, initial: Inboxes) {
  const [inboxes, setInboxes] = useState<Inboxes>(initial);
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [signedOut, setSignedOut] = useState(false);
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

  // Refresh and pagination share one generation per account. Only the latest read can publish.
  const reads = useRef(new Map<string, symbol>());
  const loadAccount = useCallback(async (accountId: string) => {
    const token = Symbol();
    reads.current.set(accountId, token);
    const current = () => reads.current.get(accountId) === token && live.current.accounts.some((a) => a.id === accountId);
    const previous = live.current.inboxes[accountId] ?? null;
    const data = await loadInbox(accountId, previous, limits.current[accountId]).catch((error: unknown) => {
      if (current()) throw error;
      return null;
    });
    if (!data || !current()) return null;
    // Older unread that comes into the list (more loaded, or newer mail read) is not new.
    const newestBefore = Math.max(-Infinity, ...(previous?.messages ?? []).map((m) => m.receivedAt));
    const previousIds = new Set(previous?.messages.map((m) => m.id));
    const arrived = previous ? data.messages.filter((m) => m.receivedAt > newestBefore && !previousIds.has(m.id)) : [];
    const snapshot: InboxSnapshot = { ...data, updated: Date.now() };
    // Show the mail first; saving it only matters for the next time the popup opens.
    setInboxes((prev) => ({ ...prev, [accountId]: snapshot }));
    if (arrived.length) setFreshIds((prev) => [...prev, ...arrived.map(messageKey)]);
    await writeInbox(accountId, snapshot);
    if (!current()) return null;
    if (accountId === PRIMARY_ID && data.email) await updateShared("accounts", (list) => withPrimaryEmail(list, data.email));
    return { accountId, snapshot, arrived, current };
  }, []);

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
        return [...retried, ...failures.filter((f) => f.account.id !== PRIMARY_ID && needsReconnect(f.reason)).map((f) => f.account.id)];
      });
      const primaryFailure = failures.find((f) => f.account.id === PRIMARY_ID);
      if (completed.has(PRIMARY_ID)) {
        setSignedOut(Boolean(primaryFailure && needsChromeSignin(primaryFailure.reason) && !live.current.inboxes[PRIMARY_ID]));
      }
      const other = failures.find((f) => !(f.account.id !== PRIMARY_ID && needsReconnect(f.reason)));
      if (other && navigator.onLine) setError(other.reason);

      if (loaded.length) {
        await updateShared("signin", (s) => ({ ...s, startedAt: 0, error: null }));
        // Mail already seen here should not trigger a background notification later.
        const known = await readKnown();
        const seen = Object.fromEntries(loaded.filter((r) => r.current()).map(({ accountId, snapshot }) => [
          accountId, Object.fromEntries(snapshot.messages.map((m) => [m.id, { automated: isAutomated(m.from.email) }])),
        ]));
        await writeKnown({ ...known, ...seen });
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

  return { inboxes, reconnect, signedOut, offline, refreshing, loadingMore, error, setError, freshIds, markSeen, load, loadMore };
}
