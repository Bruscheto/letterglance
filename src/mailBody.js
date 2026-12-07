/**
 * Turns an email body into paragraphs of plain text segments and links, so the popup never inserts mail HTML.
 * A paragraph is an array of segments: { text: string, href?: string }.
 */

const BODY_LIMIT = 6000;
const BLOCK_TAGS = new Set([
  "P", "DIV", "LI", "UL", "OL", "TABLE", "TBODY", "THEAD", "TFOOT", "TR", "TD", "TH", "SECTION", "ARTICLE",
  "HEADER", "FOOTER", "MAIN", "ASIDE", "NAV", "CENTER", "PRE", "FORM", "FIGURE", "H1", "H2", "H3", "H4", "H5", "H6", "HR",
]);
const SKIP_TAGS = new Set(["STYLE", "SCRIPT", "HEAD", "TITLE", "NOSCRIPT", "TEMPLATE", "SVG", "BUTTON", "INPUT", "SELECT"]);
// Preheaders and tracking spacers are hidden with inline styles.
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|max-height\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d])/i;
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export function safeHref(href) {
  if (!href) return null;
  try {
    const url = new URL(href.trim());
    return SAFE_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Splits text into plain and link segments for any bare http(s) URLs. */
export function linkify(text) {
  const segments = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0].replace(TRAILING_PUNCTUATION, "");
    const href = safeHref(url);
    if (!href) continue;
    if (match.index > last) segments.push({ text: text.slice(last, match.index) });
    segments.push({ text: url, href });
    last = match.index + url.length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments;
}

function tidy(segments) {
  const merged = segments.reduce((out, segment) => {
    const prev = out.at(-1);
    if (prev && prev.href === segment.href) return [...out.slice(0, -1), { ...prev, text: prev.text + segment.text }];
    return [...out, segment];
  }, []);
  const cleaned = merged.map((s) => ({ ...s, text: s.text.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n") }));
  if (cleaned.length) {
    cleaned[0] = { ...cleaned[0], text: cleaned[0].text.replace(/^\s+/, "") };
    cleaned[cleaned.length - 1] = { ...cleaned.at(-1), text: cleaned.at(-1).text.replace(/\s+$/, "") };
  }
  return cleaned.filter((s) => s.text);
}

function isHidden(element) {
  return HIDDEN_STYLE.test(element.getAttribute("style") || "")
    || element.hasAttribute("hidden")
    || element.classList.contains("gmail_quote")
    || (element.tagName === "BLOCKQUOTE" && element.getAttribute("type") === "cite");
}

export function htmlToParagraphs(html, limit = BODY_LIMIT) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const paragraphs = [];
  let current = [];
  let length = 0;

  const flush = () => {
    const paragraph = tidy(current);
    current = [];
    if (!paragraph.length || length >= limit) return;
    length += paragraph.reduce((sum, s) => sum + s.text.length, 0);
    paragraphs.push(paragraph);
  };

  const walk = (node, href) => {
    if (length >= limit) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent.replace(/\s+/g, " ");
      if (text.trim() || current.length) current.push(href ? { text, href } : { text });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || SKIP_TAGS.has(node.tagName) || isHidden(node)) return;
    if (node.tagName === "BR") {
      current.push(href ? { text: "\n", href } : { text: "\n" });
      return;
    }
    const block = BLOCK_TAGS.has(node.tagName);
    if (block) flush();
    const link = node.tagName === "A" ? safeHref(node.getAttribute("href")) ?? href : href;
    node.childNodes.forEach((child) => walk(child, link));
    if (block) flush();
  };

  walk(doc.body, undefined);
  flush();
  return paragraphs;
}

// Drops the quoted reply chain so the preview shows only what this message says.
function stripQuoted(text) {
  const cut = text.search(/\n[^\n]*\bOn .{6,120}\bwrote:\s*\n/);
  const own = cut > 0 ? text.slice(0, cut) : text;
  return own.split("\n").filter((line) => !line.startsWith(">")).join("\n");
}

export function textToParagraphs(text, limit = BODY_LIMIT) {
  return stripQuoted(text.replace(/\r/g, ""))
    .slice(0, limit)
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/[ \t]+\n/g, "\n").trim())
    .filter(Boolean)
    .map(linkify);
}

/**
 * A paragraph that is just one short link is a call to action ("Verify your email") and is shown as a button.
 * @returns {{ text: string, href: string, host: string } | null}
 */
export function callToAction(paragraph) {
  if (paragraph.length !== 1 || !paragraph[0].href || paragraph[0].text.length > 48) return null;
  const { text, href } = paragraph[0];
  if (/^https?:\/\//i.test(text) || href.startsWith("mailto:")) return null;
  return { text, href, host: new URL(href).hostname.replace(/^www\./, "") };
}
