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

/** A long bare URL as its site and the start of its path, so a tracking link doesn't fill the popup. The link keeps the whole address. */
export function shownText({ text, href }: Segment): string {
  if (!href || text.length <= MAX_SHOWN_URL || !/^https?:\/\/\S+$/i.test(text)) return text;
  const { host, pathname } = new URL(href);
  const path = pathname.length > 1 ? pathname : "";
  return host + (path.length > 16 ? path.slice(0, 15) : path) + "…";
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
  return { text: only.text, href: only.href, host: new URL(only.href).hostname.replace(/^www\./, "") };
}
