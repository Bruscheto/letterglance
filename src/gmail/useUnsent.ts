import { useCallback, useEffect, useState } from "react";
import { forgetUnsent, listUnsent } from "../shared/outbox.ts";
import type { UnsentReply } from "../shared/outbox.ts";
import type { Account, UnsentNotice } from "../shared/types.ts";

/** Replies Chrome closed on, counted per connected account, until the user dismisses the note or opens the drafts. */
export function useUnsent(accounts: Account[]): { notices: UnsentNotice[]; forget: (accountId: string) => Promise<void> } {
  const [replies, setReplies] = useState<UnsentReply[]>([]);
  useEffect(() => {
    listUnsent().then(setReplies).catch((error: unknown) => console.warn("Letterglance could not read unsent replies", error));
  }, []);
  const forget = useCallback(async (accountId: string) => {
    setReplies((prev) => prev.filter((reply) => reply.accountId !== accountId));
    await forgetUnsent(accountId).catch((error: unknown) => console.warn("Letterglance could not forget unsent replies", error));
  }, []);
  const notices = accounts.flatMap(({ id }) => {
    const count = replies.filter((reply) => reply.accountId === id).length;
    return count ? [{ accountId: id, count, dismiss: () => void forget(id) }] : [];
  });
  return { notices, forget };
}
