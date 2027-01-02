/**
 * Turns an email body into paragraphs of plain text segments and links, so the popup never inserts mail HTML.
 * HTML parsing needs DOMParser, so htmlToParagraphs only runs in the popup, never in the background worker.
 */
import type { Segment } from "../shared/types.ts";

/** Long enough for nearly all mail people write, forwards included. What is longer says so and links to Gmail. */
const BODY_LIMIT = 20_000;
const MAX_CTA_LENGTH = 48;
const BLOCK_TAGS = new Set([
  "P", "DIV", "LI", "UL", "OL", "TABLE", "TBODY", "THEAD", "TFOOT", "TR", "TD", "TH", "SECTION", "ARTICLE",
  "HEADER", "FOOTER", "MAIN", "ASIDE", "NAV", "CENTER", "PRE", "FORM", "FIGURE", "H1", "H2", "H3", "H4", "H5", "H6", "HR",
]);
const SKIP_TAGS = new Set(["STYLE", "SCRIPT", "HEAD", "TITLE", "NOSCRIPT", "TEMPLATE", "SVG", "BUTTON", "INPUT", "SELECT"]);
// Preheaders and tracking spacers are hidden with inline styles.
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|max-height\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d])/i;
/** How Gmail (in any language) and Apple Mail introduce a forwarded message. Outlook's "Original Message" line also starts replies. */
const FORWARDED = /^\s*(-{5,}(?!\s*Original Message)|Begin forwarded message\b|开始转发的(邮件|信息)|下面是被转发的邮件)/i;
const FORWARDED_LINE = /^(-{5,} ?(?!Original Message)[^\n-]+ ?-{5,}|Begin forwarded message:|开始转发的(邮件|信息)[:：]|下面是被转发的邮件[:：])\s*$/im;
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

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

function tidy(segments: Segment[]): Segment[] {
  const merged: Segment[] = [];
  for (const segment of segments) {
    const prev = merged.at(-1);
    if (prev && prev.href === segment.href) prev.text += segment.text;
    else merged.push({ ...segment });
  }
  const cleaned = merged.map((s) => ({ ...s, text: s.text.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n") }));
  const last = cleaned.length - 1;
  return cleaned
    .map((s, i) => {
      const start = i === 0 ? s.text.replace(/^\s+/, "") : s.text;
      return { ...s, text: i === last ? start.replace(/\s+$/, "") : start };
    })
    .filter((s) => s.text);
}

const isHidden = (element: Element): boolean =>
  HIDDEN_STYLE.test(element.getAttribute("style") || "") || element.hasAttribute("hidden");

const isQuote = (element: Element): boolean =>
  element.classList.contains("gmail_quote") || (element.tagName === "BLOCKQUOTE" && element.getAttribute("type") === "cite");

export interface BodyText {
  paragraphs: Segment[][];
  /** The message goes on after these paragraphs. */
  truncated: boolean;
}

/** Earlier messages quoted under a reply are left out; a forwarded message is what the mail is about, so it stays whole. */
export function htmlToBody(html: string, limit = BODY_LIMIT): BodyText {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const paragraphs: Segment[][] = [];
  let current: Segment[] = [];
  let length = 0;
  let truncated = false;

  const flush = () => {
    const paragraph = tidy(current);
    current = [];
    if (!paragraph.length) return;
    if (length >= limit) {
      truncated = true;
      return;
    }
    length += paragraph.reduce((sum, s) => sum + s.text.length, 0);
    paragraphs.push(paragraph);
  };

  const walk = (node: Node, href: string | undefined, forwarded: boolean): void => {
    if (truncated) return;
    if (node.nodeType === TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ");
      if (text.trim() || current.length) current.push(href ? { text, href } : { text });
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const element = node as Element;
    if (SKIP_TAGS.has(element.tagName) || isHidden(element)) return;
    if (element.tagName === "BR") {
      current.push(href ? { text: "\n", href } : { text: "\n" });
      return;
    }
    const quote = !forwarded && isQuote(element);
    if (quote && !FORWARDED.test(element.textContent ?? "")) return;
    const block = BLOCK_TAGS.has(element.tagName);
    if (block) flush();
    const link = element.tagName === "A" ? safeHref(element.getAttribute("href")) ?? href : href;
    element.childNodes.forEach((child) => walk(child, link, forwarded || quote));
    if (block) flush();
  };

  walk(doc.body, undefined, false);
  flush();
  return { paragraphs, truncated };
}

// Drops the quoted reply chain so the preview shows only what this message says.
function stripQuoted(text: string): string {
  const cut = text.search(/\n[^\n]*\bOn .{6,120}\bwrote:\s*\n/);
  const forward = text.search(FORWARDED_LINE);
  if (forward >= 0 && (cut <= 0 || forward < cut)) return text;
  const own = cut > 0 ? text.slice(0, cut) : text;
  return own.split("\n").filter((line) => !line.startsWith(">")).join("\n");
}

export function textToBody(text: string, limit = BODY_LIMIT): BodyText {
  const own = stripQuoted(text.replace(/\r/g, "")).trimEnd();
  const paragraphs = own.slice(0, limit)
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/[ \t]+\n/g, "\n").trim())
    .filter(Boolean)
    .map(linkify);
  return { paragraphs, truncated: own.length > limit };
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
