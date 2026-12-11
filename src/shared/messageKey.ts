/** Popup IDs are account-scoped. Gmail and inbox snapshots use the original provider ID.
 * Keep newlines out of keys because the popup joins selections and glance IDs with them. */
export const knownKey = (accountId: string, id: string): string => encodeURIComponent(accountId) + ":" + id;

/** Old alarms and pending replies may still carry a bare Gmail ID. */
export const gmailId = (key: string): string => key.slice(key.indexOf(":") + 1);

export const messageKey = (message: { accountId: string; id: string }): string => knownKey(message.accountId, message.id);
