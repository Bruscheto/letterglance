import { useCallback, useEffect, useRef, useState } from "react";
import { contextFrom, emptyCache, markOf, refreshGlance, setSenderMark, withMark, writeGlanced } from "./glance.ts";
import type { GlanceCache } from "./glance.ts";
import type { Inboxes } from "./useInboxes.ts";
import type { Account, GlanceContext, Sender, SenderMark } from "../shared/types.ts";

export interface GlanceStart {
  caches: Record<string, GlanceCache>;
  glanced: string[];
}

/**
 * The glance for the popup: brings each account's sender lookups up to date whenever its inbox changes, applies
 * sender choices at once, and records which needs-you mail has been seen.
 */
export function useGlance(accounts: Account[], inboxes: Inboxes, initial: GlanceStart) {
  const [caches, setCaches] = useState(initial.caches);
  const [glanced, setGlanced] = useState(initial.glanced);
  const live = useRef({ caches, glanced });
  live.current = { caches, glanced };
  /** One refresh per account at a time; a change meanwhile runs once more after it. */
  const running = useRef(new Map<string, Promise<void>>());

  const stamps = accounts.map((a) => `${a.id}:${a.email}:${inboxes[a.id]?.updated ?? 0}`).join("\n");
  useEffect(() => {
    for (const account of accounts) {
      const snapshot = inboxes[account.id];
      if (!snapshot) continue;
      const previous = running.current.get(account.id) ?? Promise.resolve();
      const next = previous
        .then(() => refreshGlance(account.id, snapshot.email || account.email, snapshot.messages))
        .then((cache) => setCaches((prev) => ({ ...prev, [account.id]: cache })))
        .catch((error: unknown) => console.warn("Letterglance could not check what needs you", error));
      running.current.set(account.id, next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh when an inbox or address changes
  }, [stamps]);

  const contexts: Record<string, GlanceContext> = Object.fromEntries(accounts.map((a) => [a.id, contextFrom(caches[a.id])]));

  /** Applies the choice at once, then saves it in Gmail; puts it back if Gmail refuses. */
  const mark = useCallback(async (accountId: string, sender: Sender, choice: SenderMark | null, messageId?: string) => {
    const before = live.current.caches[accountId] ?? emptyCache();
    setCaches((prev) => ({ ...prev, [accountId]: withMark(prev[accountId] ?? emptyCache(), sender, choice, messageId) }));
    try {
      const saved = await setSenderMark(accountId, sender, choice, messageId);
      setCaches((prev) => ({ ...prev, [accountId]: saved }));
    } catch (error) {
      setCaches((prev) => ({ ...prev, [accountId]: before }));
      throw error;
    }
  }, []);

  const currentMark = useCallback((accountId: string, sender: Sender) => markOf(live.current.caches[accountId], sender), []);

  const markGlanced = useCallback((ids: string[]) => {
    const fresh = ids.filter((id) => !live.current.glanced.includes(id));
    if (!fresh.length) return;
    const next = [...live.current.glanced, ...fresh];
    live.current.glanced = next;
    setGlanced(next);
    writeGlanced(next).catch((error: unknown) => console.warn("Letterglance could not keep seen mail", error));
  }, []);

  return { contexts, glanced, mark, currentMark, markGlanced };
}
