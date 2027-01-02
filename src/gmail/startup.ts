import { readAnyAppShortcut } from "../extension/anyAppShortcut.ts";
import { webClientId } from "./auth.ts";
import { NO_ASSIST, readAssistStart } from "../ai/session.ts";
import type { AssistStart } from "../ai/session.ts";
import { readGlanceCache, readGlanced } from "./glance.ts";
import { readSpamMatches } from "./spam.ts";
import type { GlanceStart } from "./useGlance.ts";
import { cachedInbox } from "./useInboxes.ts";
import type { Inboxes } from "./useInboxes.ts";
import { migrateLegacyStorage, moveChromeAccount, readBodies, readCheckedAt, readShared, readStarred } from "../shared/store.ts";
import type { Bodies, CheckedAt, ListSnapshot, SharedState } from "../shared/store.ts";
import type { SpamMatch } from "../shared/types.ts";

export interface PopupStart {
  /** False when this build has no OAuth client, so nobody can sign in. */
  configured: boolean;
  shared: SharedState;
  inboxes: Inboxes;
  bodies: Bodies;
  starred: ListSnapshot | null;
  glance: GlanceStart;
  spam: SpamMatch[];
  checkedAt: CheckedAt;
  assist: AssistStart;
}

/** Everything the popup's first frame needs, read before React renders so it opens with mail on screen. */
export async function readPopupStart(): Promise<PopupStart> {
  await migrateLegacyStorage();
  await moveChromeAccount();
  const [clientId, checkedAt, shared, bodies, starred, glanced, assist] = await Promise.all([
    webClientId().catch(() => null), readCheckedAt(), readShared(), readBodies(), readStarred(), readGlanced(),
    readAssistStart().catch((error: unknown) => {
      console.warn("Letterglance could not read Assist settings", error);
      return NO_ASSIST;
    }),
    readAnyAppShortcut(),
  ]);
  const [spam, entries] = await Promise.all([readSpamMatches(shared.accounts.map((a) => a.id)), Promise.all(shared.accounts.map(async (a) => {
    const [inbox, cache] = await Promise.all([cachedInbox(a.id), readGlanceCache(a.id)]);
    return [a.id, inbox, cache] as const;
  }))]);
  const caches = Object.fromEntries(entries.flatMap(([id, , cache]) => (cache ? [[id, cache]] : [])));
  return { configured: Boolean(clientId), shared, inboxes: Object.fromEntries(entries.map(([id, inbox]) => [id, inbox])), bodies, starred, glance: { caches, glanced }, spam, checkedAt, assist };
}
