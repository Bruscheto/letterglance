/**
 * Each account's Gmail signature as plain text, for the end of replies. Kept in chrome.storage.session only.
 * The HTML is parsed with DOMParser, so this runs in the popup, never in the background worker.
 */
import { safeHref } from "./links.ts";
import { gmail } from "./client.ts";

export interface SendAs {
  sendAsEmail?: string;
  signature?: string;
  isPrimary?: boolean;
}

interface CachedSignature {
  email: string;
  text: string;
  fetchedAt: number;
}

const PREFIX = "lg:signature:";
const FRESH_MS = 10 * 60_000;
const BLOCKS = new Set(["ADDRESS", "BLOCKQUOTE", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "OL", "P", "PRE", "TABLE", "TR", "UL"]);
const SKIPPED = new Set(["HEAD", "IMG", "SCRIPT", "STYLE", "TITLE"]);
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const keyFor = (accountId: string): string => PREFIX + accountId;

/** "Acme <https://acme.com>", or just the text when it already is the address. */
function linkText(text: string, href: string | null): string {
  // A linked logo has no text; its address alone would only be noise.
  if (!href || !safeHref(href) || !text.trim()) return text;
  const address = href.trim().replace(/^mailto:/i, "");
  const bare = (value: string) => value.replace(/^(mailto:|https?:\/\/)/i, "").replace(/\/$/, "").toLowerCase();
  return bare(text.trim()) === bare(address) ? text : `${text} <${address}>`;
}

/** Starts a new line unless one was just started, so nested and sibling blocks don't leave blank lines. */
function breakLine(out: string[]): void {
  const last = out.at(-1);
  if (last !== undefined && !last.endsWith("\n")) out.push("\n");
}

function walk(node: Node, out: string[]): void {
  if (node.nodeType === TEXT_NODE) {
    out.push((node.textContent ?? "").replace(/\s+/g, " "));
    return;
  }
  if (node.nodeType !== ELEMENT_NODE) return;
  const element = node as Element;
  if (SKIPPED.has(element.tagName)) return;
  if (element.tagName === "BR") {
    out.push("\n");
    return;
  }
  const block = BLOCKS.has(element.tagName);
  if (block) breakLine(out);
  if (element.tagName === "A") {
    out.push(linkText((element.textContent ?? "").replace(/\s+/g, " "), element.getAttribute("href")));
  } else {
    element.childNodes.forEach((child) => walk(child, out));
  }
  if (block) breakLine(out);
  if (element.tagName === "TD" || element.tagName === "TH") out.push(" ");
}

/** Gmail's HTML signature as plain text: one line per block or <br>, links as "text <url>", no images, no blank runs. */
export function signatureText(html: string): string {
  if (!html.trim()) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out: string[] = [];
  walk(doc.body, out);
  return out.join("")
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The send-as entry for the reply's From address, or the primary one when none matches. */
export function pickSendAs(list: SendAs[], email: string): SendAs | undefined {
  const wanted = email.toLowerCase();
  return list.find((s) => wanted && s.sendAsEmail?.toLowerCase() === wanted) ?? list.find((s) => s.isPrimary);
}

function parseCached(value: unknown): CachedSignature | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.email !== "string" || typeof v.text !== "string" || typeof v.fetchedAt !== "number") return null;
  return { email: v.email, text: v.text, fetchedAt: v.fetchedAt };
}

/** What this browser session already knows, without asking Gmail. */
export async function cachedSignature(accountId: string, email: string): Promise<CachedSignature | null> {
  const key = keyFor(accountId);
  const cached = parseCached((await chrome.storage.session.get(key))[key]);
  return cached && cached.email === email.toLowerCase() ? cached : null;
}

/** The account's signature as plain text ("" for none), from the session cache while fresh, otherwise from Gmail. */
export async function loadSignature(accountId: string, email: string, now = Date.now(), current = () => true): Promise<string> {
  const cached = await cachedSignature(accountId, email);
  if (cached && now - cached.fetchedAt < FRESH_MS) return cached.text;
  const { sendAs = [] } = await gmail<{ sendAs?: SendAs[] }>("settings/sendAs", {}, accountId);
  const text = signatureText(pickSendAs(sendAs, email)?.signature ?? "");
  const entry: CachedSignature = { email: email.toLowerCase(), text, fetchedAt: now };
  if (current()) await chrome.storage.session.set({ [keyFor(accountId)]: entry });
  return text;
}

export function removeSignature(accountId: string): Promise<void> {
  return chrome.storage.session.remove(keyFor(accountId));
}
