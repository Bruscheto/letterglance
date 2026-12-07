/**
 * The toolbar badge number, shared by the popup and the background worker.
 * @param {{ badge: "all" | "people" | "off" }} settings
 * @param {{ account: { badge: boolean }, unread: number, people: number }[]} rows unread counts with snoozed mail already removed
 */
export function badgeCount(settings, rows) {
  if (settings.badge === "off") return 0;
  return rows
    .filter((row) => row.account.badge !== false)
    .reduce((sum, row) => sum + (settings.badge === "people" ? row.people : row.unread), 0);
}

export function badgeText(count) {
  if (!count) return "";
  return count > 99 ? "99+" : String(count);
}

export const BADGE_COLOR = "#24272c";
