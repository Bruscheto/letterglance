/**
 * Reading spam for mail that may be for the user, and moving it. Matches are kept in chrome.storage.session, so
 * senders and subjects never reach the disk. Their text is never kept or shown: the user looks at it in Gmail.
 */
import { hasWrittenTo } from "./glance.ts";
import { NO_SUBJECT, gmail, isAutomated, listIds, modify, parseAddresses, parseFrom, decodeEntities } from "./client.ts";
import { isPersonalSpam, matchSpam } from "../shared/spam.ts";
import type { SpamCandidate, SpamContext } from "../shared/spam.ts";
import { senderKey } from "../shared/glance.ts";
import { sessionKeys } from "../shared/store.ts";
import type { SpamMatch } from "../shared/types.ts";

/** Unread spam listed per check; older mail than this has had its chance. */
const MAX_LISTED = 100;
/** Messages read at once, so a full spam folder doesn't hit Gmail's limit on simultaneous requests. */
const BATCH = 10;

const SPAM_PREFIX = "lg:spam:";
const cacheKey = (accountId: string): string => SPAM_PREFIX + accountId;

/** Cached per account in session memory. */
export interface SpamCache {
  /** When the account was last checked. */
  at: number;
  /** Ids already looked at and still in spam. */
  checked: string[];
  matches: SpamMatch[];
}

export async function readSpamCache(accountId: string): Promise<SpamCache | null> {
  const key = cacheKey(accountId);
  const stored = (await chrome.storage.session.get(key))[key] as SpamCache | undefined;
  return stored && Array.isArray(stored.matches) ? stored : null;
}

export function writeSpamCache(accountId: string, cache: SpamCache): Promise<void> {
  return chrome.storage.session.set({ [cacheKey(accountId)]: cache });
}

export function removeSpamCache(accountId: string): Promise<void> {
  return chrome.storage.session.remove(cacheKey(accountId));
}

export async function clearSpamCaches(): Promise<void> {
  const keys = (await sessionKeys()).filter((key) => key.startsWith(SPAM_PREFIX));
  if (keys.length) await chrome.storage.session.remove(keys);
}

export const touchesSpam = (changes: Record<string, unknown>): boolean => Object.keys(changes).some((key) => key.startsWith(SPAM_PREFIX));

export async function readSpamMatches(accountIds: string[]): Promise<SpamMatch[]> {
  const caches = await Promise.all(accountIds.map(readSpamCache));
  return caches.flatMap((cache) => cache?.matches ?? []);
}

/** Takes a match off the list when the user moves it, or puts it back when they undo that. */
export async function setSpamMatch(match: SpamMatch, listed: boolean): Promise<void> {
  const cache = await readSpamCache(match.accountId);
  if (!cache) return;
  const others = cache.matches.filter((m) => m.id !== match.id);
  await writeSpamCache(match.accountId, { ...cache, matches: listed ? [...others, match] : others });
}

export function changeSpam(id: string, spam: boolean, account: string): Promise<unknown> {
  return modify(id, spam ? { addLabelIds: ["SPAM"], removeLabelIds: ["INBOX"] } : { addLabelIds: ["INBOX"], removeLabelIds: ["SPAM"] }, account);
}

export async function listSpam(account: string): Promise<string[]> {
  return (await listIds("labelIds=SPAM&labelIds=UNREAD&includeSpamTrash=true", account, MAX_LISTED)).map((ref) => ref.id);
}

const HEADERS = ["From", "To", "Subject", "Authentication-Results", "List-Id", "List-Unsubscribe", "Precedence"]
  .map((name) => "metadataHeaders=" + name).join("&");

interface RawSpam {
  threadId: string;
  internalDate: string;
  snippet?: string;
  payload?: { headers?: { name: string; value: string }[] };
}

async function loadCandidate(id: string, account: string): Promise<SpamCandidate & { threadId: string; receivedAt: number }> {
  const item = await gmail<RawSpam>(`messages/${encodeURIComponent(id)}?format=metadata&${HEADERS}`, {}, account);
  const all = (name: string) => (item.payload?.headers ?? []).filter((h) => h.name.toLowerCase() === name).map((h) => h.value);
  const from = parseFrom(all("from")[0]);
  return {
    threadId: item.threadId,
    receivedAt: Number(item.internalDate),
    from,
    to: parseAddresses(all("to").join(", ")),
    subject: all("subject")[0] || NO_SUBJECT,
    snippet: decodeEntities(item.snippet || ""),
    automated: isAutomated(from.email),
    bulk: Boolean(all("list-id").length || all("list-unsubscribe").length || /\b(bulk|list|junk)\b/i.test(all("precedence").join(" "))),
    authResults: all("authentication-results"),
  };
}

export interface SpamResult {
  id: string;
  receivedAt: number;
  match: SpamMatch | null;
}

/** Looks at these messages. One that can't be read now is left out, so the next check tries it again. */
export async function scanSpam(ids: string[], account: string, context: Pick<SpamContext, "self" | "never"> & { sent: Record<string, boolean> }): Promise<SpamResult[]> {
  const lookups = new Map<string, Promise<boolean>>();
  const isContact = (address: string): Promise<boolean> => {
    const known = context.sent[address];
    if (known !== undefined) return Promise.resolve(known);
    const lookup = lookups.get(address) ?? hasWrittenTo(account, address);
    lookups.set(address, lookup);
    return lookup;
  };
  const look = async (id: string): Promise<SpamResult[]> => {
    try {
      const candidate = await loadCandidate(id, account);
      const contact = isPersonalSpam(candidate, context) && (await isContact(senderKey(candidate.from)));
      const found = matchSpam(candidate, { ...context, contact });
      const { threadId, from, subject, receivedAt } = candidate;
      return [{ id, receivedAt, match: found && { id, threadId, accountId: account, from, subject, receivedAt, ...found } }];
    } catch (error) {
      console.warn("Letterglance could not check a message in spam", error);
      return [];
    }
  };
  const results: SpamResult[] = [];
  for (let start = 0; start < ids.length; start += BATCH) {
    results.push(...(await Promise.all(ids.slice(start, start + BATCH).map(look))).flat());
  }
  return results;
}
