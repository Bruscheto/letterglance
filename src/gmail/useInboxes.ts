import { useCallback, useEffect, useRef, useState } from "react";
import { isAutomated, loadInbox } from "./client.ts";
import { RECONNECT_MESSAGE } from "./auth.ts";
import { PRIMARY_ID, readInbox, updateShared, withPrimaryEmail, writeInbox } from "../shared/store.ts";
import type { InboxSnapshot } from "../shared/store.ts";
import type { Account, Message } from "../shared/types.ts";

const CACHE_MS = 86_400_000;
/** The worker refreshes snapshots every minute; one this recent is shown as is when the popup opens. */
const FRESH_MS = 30_000;

export type Inboxes = Record<string, InboxSnapshot | null>;

export interface LoadResult {
  arrived: Message[];
  failed: number;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong. Please try again.");
const needsReconnect = (error: unknown): boolean => errorMessage(error) === RECONNECT_MESSAGE;
const needsChromeSignin = (error: unknown): boolean => /^Chrome sign-in/.test(errorMessage(error));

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
  const [error, setError] = useState<string | null>(null);
  const [freshIds, setFreshIds] = useState<string[]>([]);
  const live = useRef({ accounts, inboxes });
  live.current = { accounts, inboxes };

  const loadAccount = useCallback(async (accountId: string) => {
    const previous = live.current.inboxes[accountId] ?? null;
    const data = await loadInbox(accountId, previous);
    const arrived = previous ? data.messages.filter((m) => !previous.messages.some((p) => p.id === m.id)) : [];
    const snapshot: InboxSnapshot = { ...data, updated: Date.now() };
    await writeInbox(accountId, snapshot);
    if (accountId === PRIMARY_ID && data.email) await updateShared("accounts", (list) => withPrimaryEmail(list, data.email));
    setInboxes((prev) => ({ ...prev, [accountId]: snapshot }));
    if (arrived.length) setFreshIds((prev) => [...prev, ...arrived.map((m) => m.id)]);
    return { accountId, snapshot, arrived };
  }, []);

  const load = useCallback(async (ids?: string[]): Promise<LoadResult> => {
    const list = live.current.accounts.filter((a) => !ids || ids.includes(a.id));
    if (!list.length) return { arrived: [], failed: 0 };
    setRefreshing(true);
    setError(null);
    const results = await Promise.allSettled(list.map((a) => loadAccount(a.id)));
    const failures = results.flatMap((r, i) => (r.status === "rejected" ? [{ account: list[i], reason: r.reason as unknown }] : []));
    const loaded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));

    setOffline(!navigator.onLine);
    setReconnect((prev) => {
      const retried = prev.filter((id) => !list.some((a) => a.id === id));
      return [...retried, ...failures.filter((f) => f.account.id !== PRIMARY_ID && needsReconnect(f.reason)).map((f) => f.account.id)];
    });
    const primaryFailure = failures.find((f) => f.account.id === PRIMARY_ID);
    if (primaryFailure || list.some((a) => a.id === PRIMARY_ID)) {
      setSignedOut(Boolean(primaryFailure && needsChromeSignin(primaryFailure.reason) && !live.current.inboxes[PRIMARY_ID]));
    }
    const other = failures.find((f) => !(f.account.id !== PRIMARY_ID && needsReconnect(f.reason)));
    if (other && navigator.onLine) setError(errorMessage(other.reason));

    if (loaded.length) {
      await updateShared("signin", (s) => ({ ...s, startedAt: 0, error: null }));
      // Mail already seen here should not trigger a background notification later.
      const seen = Object.fromEntries(loaded.map(({ accountId, snapshot }) => [
        accountId, Object.fromEntries(snapshot.messages.map((m) => [m.id, { automated: isAutomated(m.from.email) }])),
      ]));
      await updateShared("known", (known) => ({ ...known, ...seen }));
    }
    setRefreshing(false);
    return { arrived: loaded.flatMap((l) => l.arrived), failed: failures.length };
  }, [loadAccount]);

  // Show cached mail immediately, then load everything once accounts are known.
  const idsKey = accounts.map((a) => a.id).join("\n");
  const loadedOnce = useRef(false);
  useEffect(() => {
    if (!enabled || !idsKey) return;
    let active = true;
    const ids = idsKey.split("\n");
    Promise.all(ids.map(async (id) => [id, live.current.inboxes[id] ?? (await cachedInbox(id))] as const)).then((entries) => {
      if (!active) return;
      const cached = Object.fromEntries(entries);
      setInboxes(cached);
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

  return { inboxes, reconnect, signedOut, offline, refreshing, error, setError, freshIds, markSeen, load };
}
