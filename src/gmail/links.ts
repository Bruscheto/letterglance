/** Links in mail: which ones are safe to offer, and how they are shown. */
import type { Segment } from "../shared/types.ts";

const MAX_CTA_LENGTH = 48;
const MAX_SHOWN_URL = 48;
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export function safeHref(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    const url = new URL(href.trim());
    return SAFE_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Splits text into plain and link segments for any bare http(s) URLs. */
export function linkify(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0].replace(TRAILING_PUNCTUATION, "");
    const href = safeHref(url);
    if (!href || match.index === undefined) continue;
    if (match.index > last) segments.push({ text: text.slice(last, match.index) });
    segments.push({ text: url, href });
    last = match.index + url.length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments;
}

/** Where a link goes. Proofpoint, Outlook and Google Calendar pass the links in mail through their own site, which says nothing about the target. */
export function destination(href: string): URL {
  const url = new URL(href);
  let target: string | null | undefined;
  try {
    if (/^urldefense(\.proofpoint)?\.com$/.test(url.hostname)) {
      target = url.pathname.startsWith("/v2/")
        ? decodeURIComponent((url.searchParams.get("u") ?? "").replace(/-/g, "%").replace(/_/g, "/"))
        : url.href.match(/\/v3\/__(.+?)__;/)?.[1].replace(/^(https?:)\/+/, "$1//");
    } else if (url.hostname.endsWith(".safelinks.protection.outlook.com")) target = url.searchParams.get("url");
    else if (url.hostname === "www.google.com" && url.pathname === "/url") target = url.searchParams.get("q") ?? url.searchParams.get("url");
    const safe = safeHref(target);
    return safe?.startsWith("http") ? new URL(safe) : url;
  } catch {
    return url;
  }
}

/** A long bare URL as its site and the start of its path, so a tracking link doesn't fill the popup. The link keeps the whole address. */
export function shownText({ text, href }: Segment): string {
  const bare = text.trimEnd();
  if (!href || bare.length <= MAX_SHOWN_URL || !/^https?:\/\/\S+$/i.test(bare)) return text;
  const { host, pathname, search, hash } = destination(href);
  const path = pathname.length > 1 ? pathname : "";
  const cut = path.length > 16;
  return host + (cut ? path.slice(0, 15) : path) + (cut || search || hash ? "…" : "") + text.slice(bare.length);
}

export interface CallToAction {
  text: string;
  href: string;
  host: string;
}

/** A paragraph that is just one short link is a call to action ("Verify your email") and is shown as a button. */
export function callToAction(paragraph: Segment[]): CallToAction | null {
  const [only] = paragraph;
  if (paragraph.length !== 1 || !only.href || only.text.length > MAX_CTA_LENGTH) return null;
  if (/^https?:\/\//i.test(only.text) || only.href.startsWith("mailto:")) return null;
  return { text: only.text, href: only.href, host: destination(only.href).hostname.replace(/^www\./, "") };
}
