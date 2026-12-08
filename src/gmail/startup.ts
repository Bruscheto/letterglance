import { cachedInbox } from "./useInboxes.ts";
import type { Inboxes } from "./useInboxes.ts";
import { migrateLegacyStorage, readBodies, readShared, readStarred } from "../shared/store.ts";
import type { Bodies, ListSnapshot, SharedState } from "../shared/store.ts";

export interface PopupStart {
  shared: SharedState;
  inboxes: Inboxes;
  bodies: Bodies;
  starred: ListSnapshot | null;
}

/** Everything the popup's first frame needs, read before React renders so it opens with mail on screen. */
export async function readPopupStart(): Promise<PopupStart> {
  await migrateLegacyStorage();
  const [shared, bodies, starred] = await Promise.all([readShared(), readBodies(), readStarred()]);
  const entries = await Promise.all(shared.accounts.map(async (a) => [a.id, await cachedInbox(a.id)] as const));
  return { shared, inboxes: Object.fromEntries(entries), bodies, starred };
}
