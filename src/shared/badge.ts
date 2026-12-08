import type { Account, Settings } from "./types.ts";

export interface BadgeRow {
  account: Pick<Account, "badge">;
  /** Unread count with snoozed and just-cleared mail already removed. */
  unread: number;
  /** Unread mail from people (not automated senders) among the messages Letterglance has loaded. */
  people: number;
  /** Needs-you mail the user has not seen in the popup yet. */
  needs: number;
}

const MAX_BADGE = 99;

/** The toolbar badge number, shared by the popup, the background worker and the prototype. */
export function badgeCount(settings: Pick<Settings, "badge">, rows: BadgeRow[]): number {
  if (settings.badge === "off") return 0;
  return rows
    .filter((row) => row.account.badge !== false)
    .reduce((sum, row) => sum + (settings.badge === "needs" ? row.needs : settings.badge === "people" ? row.people : row.unread), 0);
}

export function badgeText(count: number): string {
  if (!count) return "";
  return count > MAX_BADGE ? `${MAX_BADGE}+` : String(count);
}

export const BADGE_COLOR = "#24272c";
