/**
 * What the glance needs from Gmail, shared by the popup and the background worker (no DOM).
 *
 * Nothing here goes to disk. Correspondent lookups and sender choices are cached in chrome.storage.session;
 * the choices themselves live in Gmail as two hidden labels, so they follow the user to other computers.
 */
import { connectedAccounts } from "../shared/store.ts";
import { INBOX_SCAN_SIZE, gmail, listIds, parseFrom } from "./client.ts";
import { EMPTY_GLANCE, isDirectFromPerson, pendingLookups, senderKey } from "../shared/glance.ts";
import type { GlanceContext, Message, Sender, SenderMark } from "../shared/types.ts";

export const GLANCE_LABELS: Record<SenderMark, string> = {
  always: "Letterglance/Always show",
  never: "Letterglance/Doesn't need me",
};
const MARKS: readonly SenderMark[] = ["always", "never"];

/** Labelled messages read per refresh; more than this many sender choices is not a glance any more. */
const MAX_MARKED = 100;
/** Sender history lookups per refresh and at once, so a flood of new senders can't flood Gmail. */
const MAX_LOOKUPS = INBOX_SCAN_SIZE;
const LOOKUP_BATCH = 10;
/** Message ids remembered as looked up, well above what one inbox lists. */
const MAX_LOOKED_UP = 500;
/** Sender choices made on another computer show up within this long. */
const MARKS_FRESH_MS = 5 * 60_000;

const cacheKey = (accountId: string): string => "lg:glance:" + accountId;
const GLANCED_KEY = "lg:glanced";

/** Cached per account in session memory. */
export interface GlanceCache {
  self: string[];
  /** The local rule can use the main address while a failed alias lookup waits for a retry. */
  aliasesMissing?: boolean;
  sent: Record<string, boolean>;
  starred: Record<string, boolean>;
  /** Messages whose sender was already looked up: a later one asks again about a sender the user didn't know then. */
  lookedUp?: string[];
  /** Label ids by mark, once looked up; "" when the label does not exist yet. */
  labels: Partial<Record<SenderMark, string>>;
  /** Labelled message id to its mark and sender. */
  marked: Record<string, { mark: SenderMark; from: string }>;
  marksAt: number;
  moreExcluded?: boolean;
  /** When a sender choice was last saved here, so a refresh that ran meanwhile can't write older marks over it. */
  marksEdited?: number;
}

export const emptyCache = (): GlanceCache => ({ self: [], sent: {}, starred: {}, labels: {}, marked: {}, marksAt: 0, marksEdited: 0 });

export function contextFrom(cache: GlanceCache | null | undefined): GlanceContext {
  if (!cache) return EMPTY_GLANCE;
  const marked = Object.values(cache.marked);
  const senders = (mark: SenderMark) => [...new Set(marked.filter((m) => m.mark === mark).map((m) => m.from))];
  const never = senders("never");
  const exclusionsReady = !cache.aliasesMissing && !cache.moreExcluded && cache.marksAt > 0 && Date.now() - cache.marksAt < MARKS_FRESH_MS;
  return { self: cache.self, sent: cache.sent, starred: cache.starred, exclusionsReady,
    always: senders("always").filter((a) => !never.includes(a)), never };
}

export async function readGlanceCache(accountId: string): Promise<GlanceCache | null> {
  const key = cacheKey(accountId);
  const stored = (await chrome.storage.session.get(key))[key] as GlanceCache | undefined;
  return stored && Array.isArray(stored.self) ? stored : null;
}

export function writeGlanceCache(accountId: string, cache: GlanceCache): Promise<void> {
  return chrome.storage.session.set({ [cacheKey(accountId)]: cache });
}

export function removeGlanceCache(accountId: string): Promise<void> {
  return chrome.storage.session.remove(cacheKey(accountId));
}

export async function readGlanced(): Promise<string[]> {
  const stored = (await chrome.storage.session.get(GLANCED_KEY))[GLANCED_KEY];
  return Array.isArray(stored) ? (stored as string[]) : [];
}

export function writeGlanced(ids: string[]): Promise<void> {
  return chrome.storage.session.set({ [GLANCED_KEY]: ids });
}

interface SendAs { sendAsEmail?: string }
interface Label { id: string; name: string }

/** The account's own addresses: its send-as addresses, or just its main address if Gmail won't say. */
async function ownAddresses(accountId: string, email: string): Promise<Pick<GlanceCache, "self" | "aliasesMissing">> {
  const main = email ? [email.toLowerCase()] : [];
  try {
    const { sendAs = [] } = await gmail<{ sendAs?: SendAs[] }>("settings/sendAs", {}, accountId);
    const self = [...new Set([...main, ...sendAs.flatMap((s) => (s.sendAsEmail ? [s.sendAsEmail.toLowerCase()] : []))])];
    return { self, aliasesMissing: false };
  } catch (error) {
    console.warn("Letterglance could not read send-as addresses; using the main address", error);
    return { self: main, aliasesMissing: true };
  }
}

async function findLabels(accountId: string): Promise<Record<SenderMark, string>> {
  const { labels = [] } = await gmail<{ labels?: Label[] }>("labels", {}, accountId);
  const idFor = (mark: SenderMark) => labels.find((l) => l.name === GLANCE_LABELS[mark])?.id ?? "";
  return { always: idFor("always"), never: idFor("never") };
}

async function senderOf(accountId: string, id: string): Promise<string> {
  const item = await gmail<{ payload?: { headers?: { name: string; value: string }[] } }>(
    `messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From`, {}, accountId);
  return senderKey(parseFrom(item.payload?.headers?.find((h) => h.name.toLowerCase() === "from")?.value));
}

/** Reads which senders the user marked, from the labelled messages. Senders of messages seen before are reused. */
async function readMarks(accountId: string, cache: GlanceCache): Promise<Pick<GlanceCache, "labels" | "marked" | "marksAt" | "moreExcluded">> {
  const labels = await findLabels(accountId);
  let moreExcluded = false;
  const lists = await Promise.all(MARKS.map(async (mark) => {
    if (!labels[mark]) return [];
    const page = await gmail<{ messages?: { id: string }[]; nextPageToken?: string }>(
      `messages?labelIds=${encodeURIComponent(labels[mark])}&maxResults=${MAX_MARKED}`, {}, accountId);
    // Keep the bounded local lookup, but never share previews based on a partial list of excluded senders.
    if (mark === "never") moreExcluded = Boolean(page.nextPageToken);
    return (page.messages ?? []).map((ref) => ({ id: ref.id, mark }));
  }));
  const entries = await Promise.all(lists.flat().map(async ({ id, mark }) =>
    [id, { mark, from: cache.marked[id]?.from ?? (await senderOf(accountId, id)) }] as const));
  return { labels, marked: Object.fromEntries(entries), marksAt: Date.now(), moreExcluded };
}

const hasAny = async (accountId: string, query: string): Promise<boolean> =>
  (await listIds("q=" + encodeURIComponent(query), accountId, 1)).length > 0;

/** One id-only search: has the user sent mail to this address? */
export const hasWrittenTo = (accountId: string, address: string): Promise<boolean> => hasAny(accountId, `in:sent to:${address}`);

/**
 * The cache without the answers that may be out of date: the user can have replied to a stranger, or starred
 * them, since the last message from them was looked at. A sender the user knows stays known.
 */
export function withoutStaleStrangers(messages: Message[], cache: GlanceCache): GlanceCache {
  const lookedUp = new Set(cache.lookedUp);
  const context = contextFrom(cache);
  const stale = new Set(messages.filter((m) => !lookedUp.has(m.id) && isDirectFromPerson(m, context)).map((m) => senderKey(m.from))
    .filter((address) => cache.sent[address] === false && !cache.starred[address]));
  if (!stale.size) return cache;
  const keep = (answers: Record<string, boolean>) => Object.fromEntries(Object.entries(answers).filter(([address]) => !stale.has(address)));
  return { ...cache, sent: keep(cache.sent), starred: keep(cache.starred) };
}

/** Looks up what the rules still need to know about these messages' senders. Failures leave a sender unknown. */
async function lookUpSenders(accountId: string, messages: Message[], cache: GlanceCache): Promise<Pick<GlanceCache, "sent" | "starred">> {
  const pending = pendingLookups(messages, contextFrom(cache));
  const look = async (addresses: string[], query: (address: string) => string) => {
    const ask = async (address: string): Promise<[string, boolean][]> => {
      try {
        return [[address, await hasAny(accountId, query(address))]];
      } catch (error) {
        console.warn("Letterglance could not look up a sender", error);
        return [];
      }
    };
    const found: [string, boolean][] = [];
    const asked = addresses.slice(0, MAX_LOOKUPS);
    for (let start = 0; start < asked.length; start += LOOKUP_BATCH) {
      found.push(...(await Promise.all(asked.slice(start, start + LOOKUP_BATCH).map(ask))).flat());
    }
    return Object.fromEntries(found);
  };
  const sent = { ...cache.sent, ...(await look(pending.sent, (a) => `in:sent to:${a}`)) };
  // A sender the user just turned out to have written to needs no starred lookup.
  const unstarredCheck = pending.sent.filter((a) => sent[a] === false);
  const starred = { ...cache.starred, ...(await look([...pending.starred, ...unstarredCheck], (a) => `from:${a} is:starred`)) };
  return { sent, starred };
}

/**
 * Brings an account's glance up to date for these messages and keeps it in session memory. Lookups that fail
 * keep what was known, so a Gmail hiccup never hides mail; it only delays a verdict.
 */
export async function refreshGlance(accountId: string, email: string, messages: Message[]): Promise<GlanceCache> {
  const cache = (await readGlanceCache(accountId)) ?? emptyCache();
  const addresses = cache.self.length && !cache.aliasesMissing ? { self: cache.self } : await ownAddresses(accountId, email);
  const marks = Date.now() - cache.marksAt < MARKS_FRESH_MS ? cache : await readMarks(accountId, cache).catch((error: unknown) => {
    console.warn("Letterglance could not read sender choices", error);
    return cache;
  });
  const withMarks = withoutStaleStrangers(messages, { ...cache, ...marks, ...addresses });
  const lookedUp = [...new Set([...messages.map((m) => m.id), ...(cache.lookedUp ?? [])])].slice(0, Math.max(MAX_LOOKED_UP, messages.length));
  const looked: GlanceCache = { ...withMarks, ...(await lookUpSenders(accountId, messages, withMarks)), lookedUp };
  // The popup or the worker may have saved a sender choice while this ran; that choice wins over the marks read here.
  const latest = await readGlanceCache(accountId);
  const edited = latest && (latest.marksEdited ?? 0) !== (cache.marksEdited ?? 0);
  const next = edited ? { ...looked, labels: latest.labels, marked: latest.marked, marksAt: latest.marksAt,
    moreExcluded: latest.moreExcluded, marksEdited: latest.marksEdited } : looked;
  if ((await connectedAccounts()).some((a) => a.id === accountId)) await writeGlanceCache(accountId, next);
  return next;
}

async function labelId(accountId: string, mark: SenderMark, cache: GlanceCache): Promise<string> {
  const known = cache.labels[mark] || (await findLabels(accountId))[mark];
  if (known) return known;
  const created = await gmail<Label>("labels", {
    method: "POST",
    body: JSON.stringify({ name: GLANCE_LABELS[mark], labelListVisibility: "labelHide", messageListVisibility: "hide" }),
  }, accountId);
  return created.id;
}

async function relabel(accountId: string, ids: string[], body: { addLabelIds?: string[]; removeLabelIds?: string[] }): Promise<void> {
  if (!ids.length) return;
  await gmail("messages/batchModify", { method: "POST", body: JSON.stringify({ ids, ...body }) }, accountId);
}

/** The cache with a sender choice applied, before Gmail confirms it, so the list changes at once. */
export function withMark(cache: GlanceCache, sender: Sender, mark: SenderMark | null, messageId?: string): GlanceCache {
  const from = senderKey(sender);
  const kept = Object.entries(cache.marked).filter(([, v]) => v.from !== from || v.mark === mark);
  const added = mark && messageId ? [[messageId, { mark, from }] as const] : [];
  return { ...cache, marked: Object.fromEntries([...kept, ...added]) };
}

/** The choice currently saved for a sender, if any. */
export function markOf(cache: GlanceCache | undefined, sender: Sender): SenderMark | null {
  const context = contextFrom(cache);
  const from = senderKey(sender);
  return context.never.includes(from) ? "never" : context.always.includes(from) ? "always" : null;
}

/**
 * Saves a sender choice: labels the message it was chosen on and clears the other choice from that sender's
 * messages. `mark` null clears both.
 */
export async function setSenderMark(accountId: string, sender: Sender, mark: SenderMark | null, messageId?: string): Promise<GlanceCache> {
  const cache = (await readGlanceCache(accountId)) ?? emptyCache();
  const from = senderKey(sender);
  const labels = { ...cache.labels };
  for (const m of MARKS.filter((other) => other !== mark)) {
    const ids = Object.entries(cache.marked).filter(([, v]) => v.mark === m && v.from === from).map(([id]) => id);
    if (!ids.length) continue;
    labels[m] ||= (await findLabels(accountId))[m];
    if (labels[m]) await relabel(accountId, ids, { removeLabelIds: [labels[m]] });
  }
  if (mark && messageId) {
    labels[mark] = await labelId(accountId, mark, { ...cache, labels });
    await relabel(accountId, [messageId], { addLabelIds: [labels[mark]] });
  }
  // Apply the choice to the cache as it is now, so lookups a refresh saved during the Gmail calls are kept.
  const latest = (await readGlanceCache(accountId)) ?? cache;
  const found = Object.fromEntries(Object.entries(labels).filter(([, id]) => id));
  const next = withMark({ ...latest, labels: { ...latest.labels, ...found }, marksEdited: Date.now() }, sender, mark, messageId);
  if ((await connectedAccounts()).some((a) => a.id === accountId)) await writeGlanceCache(accountId, next);
  return next;
}
