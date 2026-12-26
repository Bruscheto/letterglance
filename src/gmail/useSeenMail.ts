import { useEffect } from "react";
import { isAutomated } from "./client.ts";
import { isSettled } from "../shared/glance.ts";
import { readKnown, withKnown, writeKnown } from "../shared/store.ts";
import type { Inboxes } from "./useInboxes.ts";
import type { GlanceContext, Message, NotifyMode } from "../shared/types.ts";

/** Adds to the mail the worker knows. An account it has not checked yet is left alone: its first check decides what is new. */
async function keepSeen(seen: [accountId: string, messages: Message[]][]): Promise<void> {
  const known = await readKnown();
  const added = seen.filter(([id, messages]) => known[id] && messages.some((m) => !known[id][m.id]));
  if (!added.length) return;
  await writeKnown({ ...known, ...Object.fromEntries(added.map(([id, messages]) => [
    id, withKnown(known[id], Object.fromEntries(messages.map((m) => [m.id, { automated: isAutomated(m.from.email) }]))),
  ])) });
}

/**
 * Mail shown in the popup should not notify later. With "Needs you", that waits until its sender has been looked up:
 * closed before then, the popup never said whether the message needs the user, so the worker still has to.
 */
export function useSeenMail(inboxes: Inboxes, contexts: Record<string, GlanceContext>, notify: NotifyMode): void {
  useEffect(() => {
    // Without the account's own addresses nothing has been looked up yet.
    const isShown = (id: string, m: Message) => notify !== "needs" || Boolean(contexts[id]?.self.length && isSettled([m], contexts[id]));
    const seen = Object.entries(inboxes).map(([id, inbox]): [string, Message[]] => [id, (inbox?.messages ?? []).filter((m) => isShown(id, m))]);
    keepSeen(seen).catch((error: unknown) => console.warn("Letterglance could not keep seen mail", error));
  }, [inboxes, contexts, notify]);
}
