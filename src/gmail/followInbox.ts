import { messageKey } from "../shared/messageKey.ts";
import type { InboxSnapshot } from "../shared/store.ts";

/**
 * The worker's newer snapshot for a popup that is already open. The worker lists only the newest unread, so older mail
 * the user scrolled to stays. Mail cleared here stays too, so Undo brings it back at once; the caller hides it and
 * takes it off the count, which is why it is added to the total.
 */
export function followInbox(current: InboxSnapshot, incoming: InboxSnapshot, isCleared: (key: string) => boolean): InboxSnapshot {
  const listed = new Set(incoming.messages.map((m) => m.id));
  const missing = current.messages.filter((m) => !listed.has(m.id));
  const cleared = missing.filter((m) => isCleared(messageKey(m)));
  const oldest = Math.min(...incoming.messages.map((m) => m.receivedAt));
  const hasOlder = incoming.total > incoming.messages.length;
  const older = hasOlder ? missing.filter((m) => m.receivedAt < oldest && !cleared.includes(m)) : [];
  return {
    ...incoming,
    total: incoming.total + cleared.length,
    messages: [...incoming.messages, ...cleared, ...older].sort((a, b) => b.receivedAt - a.receivedAt),
  };
}
