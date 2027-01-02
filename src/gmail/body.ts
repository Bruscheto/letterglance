/**
 * Turns an email body into blocks of plain text segments and links, so the popup never inserts mail HTML and never
 * loads anything a sender points to. Only what the layout says about the text is kept: headings, lists, tables,
 * quotes, emphasis, buttons and fine print.
 * HTML parsing needs DOMParser, so htmlToBody only runs in the popup, never in the background worker.
 */
import { EMPHASIS_SHARE, FORWARDED, FORWARDED_LINE, isLink, isPlain, largest, onlyLink, sameSize, textLength, tidy, toBlocks, toLines, withBreak } from "./drafts.ts";
import type { Draft, Mark, PicturesDraft, Run, TextDraft } from "./drafts.ts";
import { DEFAULT_SIZE, LEGIBLE, fontSize, isZero, isProse, looksLikeButton, markOf, pictureText, setApart, spaced, styleOf, styleValue } from "./mailStyle.ts";
import { readPicture } from "./pictures.ts";
import type { PictureSources } from "./pictures.ts";
import { plainBlocks } from "./plainText.ts";
import { paragraphText, segmentText } from "../shared/paragraphs.ts";
import type { Block, Segment } from "../shared/types.ts";

/** Long enough for nearly all mail people write, forwards included. What is longer says so and links to Gmail. */
export const BODY_LIMIT = 20_000;
const BLOCK_TAGS = new Set([
  "P", "DIV", "LI", "UL", "OL", "DL", "DT", "DD", "TABLE", "TBODY", "THEAD", "TFOOT", "TR", "TD", "TH", "CAPTION", "SECTION", "ARTICLE",
  "HEADER", "FOOTER", "MAIN", "ASIDE", "NAV", "CENTER", "PRE", "FORM", "FIGURE", "FIGCAPTION", "ADDRESS", "BLOCKQUOTE", "DETAILS", "SUMMARY",
  "H1", "H2", "H3", "H4", "H5", "H6", "HR",
]);
const SKIP_TAGS = new Set(["STYLE", "SCRIPT", "HEAD", "TITLE", "NOSCRIPT", "TEMPLATE", "SVG", "BUTTON", "INPUT", "SELECT"]);
// Preheaders and tracking spacers are hidden with inline styles.
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|max-height\s*:\s*0(?![.\d])/i;
const BLOCK_STYLE = /(?:^|[;\s])display\s*:\s*(?:block|table|flex|grid|list-item)\b/i;
const BULLET = /^[•●▪‣◦·○■]\s*/;
/** Answers in a form receipt, chosen or not. The large circle tells an empty choice from a "○" bullet. */
const CHOICE = /^[◉◯☑☐]$/;
const MARKER_CELL = /^(?:[•●▪‣◦·○■\-–*✓✔◉◯☑☐]|\d{1,2}[.)])$/;
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

const MAX_CELL = 80;
const MAX_LABEL = 40;
const MAX_VALUE = 200;
const MAX_COLUMNS = 8;
const MAX_DEPTH = 3;

/** What an element passes on to its text. */
interface Context {
  mark: Mark;
  size: number;
  /** Line breaks in the source show, as in `white-space: pre-wrap`. */
  pre: boolean;
  small: boolean;
  forwarded: boolean;
  quote: number;
  depth: number;
}

const isHidden = (element: Element): boolean => HIDDEN_STYLE.test(styleOf(element)) || element.hasAttribute("hidden");
const isQuote = (element: Element): boolean =>
  element.classList.contains("gmail_quote") || (element.tagName === "BLOCKQUOTE" && element.getAttribute("type") === "cite");

export interface BodyText {
  paragraphs: (Segment[] | Block)[];
  /** The message goes on after these paragraphs. */
  truncated: boolean;
  /** Pictures on the sender's sites were left out. */
  picturesLeftOut?: boolean;
}

class Reader {
  drafts: Draft[] = [];
  truncated = false;
  readonly pictures: string[] = [];
  picturesLeftOut = false;
  private runs: Run[] = [];
  private gap = true;
  private length = 0;
  private marker: string | undefined;
  private heading: 1 | 2 | undefined;
  private readonly limit: number;
  private readonly textLength: number;
  private readonly sources: PictureSources;

  constructor(body: Element, limit: number, sources: PictureSources) {
    this.sources = sources;
    this.limit = limit;
    this.textLength = body.textContent?.length ?? 0;
  }

  private add(draft: Draft, length: number) {
    if (this.length >= this.limit) {
      this.truncated = true;
      return;
    }
    this.length += length;
    this.drafts.push(draft);
  }

  /** Ends the current paragraph. An empty line, or a change of size, also ends one. */
  flush({ small, quote, depth }: Context) {
    const lines = toLines(this.runs).map(tidy);
    const blank = lines.length > 1 || /\u00a0/.test(segmentText(this.runs));
    this.runs = [];
    if (lines.every((line) => !line.length)) {
      if (blank) this.gap = true;
      return;
    }
    let open: TextDraft | undefined;
    const close = () => {
      if (!open) return;
      this.add(open, textLength(open.runs));
      open = undefined;
    };
    for (const line of lines) {
      if (!line.length) {
        close();
        this.gap = true;
        continue;
      }
      const size = largest(line);
      const bullet = this.marker === undefined && BULLET.test(line[0].text) && textLength(line) > 2;
      if (bullet) line[0].text = line[0].text.replace(BULLET, "");
      const starts = bullet || this.marker !== undefined;
      if (open && !starts && sameSize(open.size, size)) {
        open.runs = withBreak(open.runs, line);
        continue;
      }
      close();
      open = { kind: "text", runs: line.filter((run) => run.text), size, joins: !this.gap && !starts, quote, small, heading: this.heading };
      if (bullet) Object.assign(open, { depth: Math.max(depth, 1), marker: "•" });
      else if (depth) Object.assign(open, { depth, marker: this.marker });
      this.marker = undefined;
      this.gap = false;
    }
    close();
  }

  private walkAll(element: Element, context: Context) {
    for (const child of element.childNodes) this.walk(child, context);
  }

  walk(node: Node, context: Context): void {
    if (this.truncated) return;
    if (node.nodeType === TEXT_NODE) {
      // Layout tables set their text size to zero and set it again on the text itself.
      const source = node.textContent ?? "";
      if (context.size < LEGIBLE) {
        const last = this.runs.at(-1);
        if (last && !source.trim()) this.runs.push({ text: " ", size: last.size });
        return;
      }
      const text = context.pre ? source.replace(/\r/g, "") : source.replace(/[^\S\u00a0]+/g, " ");
      if (text.trim() || text.includes("\u00a0") || this.runs.length) this.runs.push({ ...context.mark, text, size: context.size });
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const element = node as Element;
    const tag = element.tagName;
    if (SKIP_TAGS.has(tag.toUpperCase()) || isHidden(element) || element.classList.contains("gmail_signature_prefix")) return;
    if (tag === "BR") {
      this.runs.push({ ...context.mark, text: "\n", size: context.size });
      return;
    }
    if (tag === "IMG") {
      const alt = element.getAttribute("alt")?.trim();
      const text = pictureText(element, context.mark);
      const isEmoji = Boolean(text) && !context.mark.href;
      const picture = isEmoji || context.small ? null : readPicture(element, context.mark.href, this.sources);
      if (picture === "remote") this.picturesLeftOut = true;
      else if (picture) {
        this.flush(context);
        this.add({ kind: "pictures", items: [picture], quote: context.quote }, 0);
        this.gap = true;
        return;
      }
      // A linked picture above all text is the sender's logo.
      if (text && (this.length || this.runs.length || !context.mark.href)) {
        this.runs.push({ ...context.mark, text, size: context.size < LEGIBLE ? DEFAULT_SIZE : context.size, picture: Boolean(context.mark.href) });
      }
      else if (alt && alt.length > 2) this.pictures.push(alt);
      return;
    }
    const role = element.getAttribute("role");
    if (role === "radio" || role === "checkbox") {
      const checked = element.getAttribute("aria-checked") === "true";
      this.runs.push({ text: `${role === "radio" ? (checked ? "◉" : "◯") : checked ? "☑" : "☐"} `, size: context.size });
      return;
    }
    const quoted = isQuote(element);
    const opens = quoted && !context.forwarded;
    if (opens && !FORWARDED.test(element.textContent ?? "")) return;

    const style = styleOf(element);
    // Outlook writes list markers as text.
    if (/mso-list\s*:\s*ignore/i.test(style)) {
      const marker = element.textContent?.trim() ?? "";
      this.marker = /\w[.)]$/.test(marker) ? marker.replace(")", ".") : "•";
      return;
    }
    const inner: Context = {
      ...context,
      mark: markOf(element, style, context.mark),
      size: fontSize(element, style, context.size),
      forwarded: context.forwarded || quoted,
      small: context.small || element.classList.contains("gmail_signature"),
      pre: /white-space\s*:/i.test(style) ? /white-space\s*:\s*(pre|break-spaces)/i.test(style) : context.pre,
    };
    if (tag === "BLOCKQUOTE" && !opens && !isZero(styleValue(style, "border")) && styleValue(style, "border") !== "none") inner.quote = Math.min(context.quote + 1, MAX_DEPTH);
    if (tag === "A" && inner.mark.href) {
      this.link(element, inner);
      return;
    }
    if (!BLOCK_TAGS.has(tag) && !BLOCK_STYLE.test(style)) {
      const apart = setApart(element, style);
      if (apart) this.runs.push({ text: " ", size: inner.size });
      this.walkAll(element, inner);
      if (apart) this.runs.push({ text: " ", size: inner.size });
      return;
    }

    this.flush(context);
    if (spaced(element, style, "top")) this.gap = true;
    this.block(element, tag, style, inner);
    this.flush(inner);
    if (spaced(element, style, "bottom")) this.gap = true;
  }

  private block(element: Element, tag: string, style: string, context: Context) {
    const level = tag.match(/^H([1-6])$/)?.[1];
    const mso = style.match(/mso-list\s*:[^;]*level(\d)/i);
    if (tag === "HR") this.add({ kind: "rule", quote: context.quote }, 0);
    else if (tag === "PRE" && isProse(style)) this.walkAll(element, { ...context, pre: true });
    else if (tag === "PRE") this.preformatted(element, context);
    else if (tag === "TR") this.row(element, context);
    else if (mso) {
      context.depth = Math.min(Number(mso[1]), MAX_DEPTH);
      this.walkAll(element, context);
      this.flush(context);
      this.marker = undefined;
    } else if (tag === "UL" || tag === "OL") {
      if (!/list-style(-type)?\s*:\s*none/i.test(style)) context.depth = Math.min(context.depth + 1, MAX_DEPTH);
      this.walkAll(element, context);
    } else if (tag === "LI") {
      const list = element.parentElement;
      const items = [...list?.children ?? []].filter((child) => child.tagName === "LI");
      const number = Number(list?.getAttribute("start") ?? 1) + items.indexOf(element);
      if (/list-style(-type)?\s*:\s*none/i.test(style)) context.depth = Math.max(context.depth - 1, 0);
      else if (context.depth) this.marker = list?.tagName === "OL" ? `${element.getAttribute("value") ?? number}.` : "•";
      this.walkAll(element, context);
      this.flush(context);
      this.marker = undefined;
    } else if (level) {
      this.heading = Number(level) <= 2 ? 1 : 2;
      this.walkAll(element, context);
      this.flush(context);
      this.heading = undefined;
    } else this.walkAll(element, context);
  }

  /** A link around several lines is a card: one paragraph, with the line that stands out as the link. */
  private link(element: Element, context: Context) {
    const inside = new Set([...element.querySelectorAll("*")].map((child) => child.tagName));
    const card = [...inside].some((tag) => BLOCK_TAGS.has(tag)) || [...element.querySelectorAll("[style]")].some((child) => BLOCK_STYLE.test(styleOf(child)));
    if (!card && !BLOCK_STYLE.test(styleOf(element))) {
      const start = this.runs.length;
      const before = this.drafts.length;
      this.walkAll(element, context);
      if (!segmentText(this.runs.slice(0, start)).trim() && looksLikeButton(element) && this.drafts.length === before) this.buttons.add(context.mark.href ?? "");
      return;
    }
    this.flush(context);
    if (spaced(element, styleOf(element), "top")) this.gap = true;
    const before = this.drafts.length;
    this.walkAll(element, context);
    this.flush(context);
    const own = this.drafts.slice(before);
    if (own.length === 1 && looksLikeButton(element)) this.buttons.add(context.mark.href ?? "");
    if (own.length > 1 && own.every((draft) => isPlain(draft) && !draft.heading)) {
      const lines = own as TextDraft[];
      const title = lines.reduce((best, line) => (line.size > best.size ? line : best));
      const runs = lines.map((line) => (line === title ? line.runs : line.runs.map(({ href: _, ...run }) => run)));
      this.drafts.splice(before, own.length, { ...lines[0], runs: runs.reduce(withBreak), size: Math.min(...lines.map((line) => line.size)), joins: false });
      this.gap = true;
    }
  }

  private readonly buttons = new Set<string>();

  isButton(draft: Draft): boolean {
    return draft.kind === "text" && onlyLink(draft) && this.buttons.has(draft.runs[0].href ?? "");
  }

  private preformatted(element: Element, context: Context) {
    for (const br of element.querySelectorAll("br")) br.replaceWith("\n");
    const text = (element.textContent ?? "").replace(/\r/g, "").replace(/^\n+|\s+$/g, "");
    if (!text) return;
    // Some lists send the whole message as preformatted text.
    if (text.length < this.textLength * EMPHASIS_SHARE) {
      this.add({ kind: "pre", text, quote: context.quote }, text.length);
      return;
    }
    for (const block of plainBlocks(text)) {
      const plain = Array.isArray(block) ? { kind: "text" as const, segments: block } : block;
      const quote = context.quote;
      if (plain.kind === "pre") this.add({ kind: "pre", text: plain.text, quote }, plain.text.length);
      else if (plain.kind === "rule") this.add({ kind: "rule", quote }, 0);
      else if (plain.kind === "text" || plain.kind === "item") {
        const item = plain.kind === "item" ? { depth: plain.depth, marker: plain.marker } : {};
        this.add({ kind: "text", runs: plain.segments.map((segment) => ({ ...segment, size: context.size })), size: context.size, joins: false,
          quote, small: plain.kind === "text" && Boolean(plain.small), ...item }, textLength(plain.segments));
      }
    }
  }

  /** Short texts side by side stay side by side. Anything else in a row is layout, and its cells follow one another. */
  private row(element: Element, context: Context) {
    const outer = this.drafts;
    const columns: Draft[][] = [];
    const cells = [...element.children].filter((child) => child.tagName === "TD" || child.tagName === "TH");
    for (const cell of cells) {
      this.drafts = [];
      this.gap = true;
      this.walk(cell, context);
      columns.push(this.drafts, ...Array.from({ length: Math.min(Number(cell.getAttribute("colspan")) || 1, MAX_COLUMNS) - 1 }, () => []));
    }
    this.drafts = outer;
    this.gap = true;
    // Pictures go above the text beside them, so that it keeps its columns.
    const isPictures = (column: Draft[]): column is PicturesDraft[] => column.length > 0 && column.every((draft) => draft.kind === "pictures");
    const pictures = columns.filter(isPictures).flat();
    if (pictures.length) outer.push({ ...pictures[0], items: pictures.flatMap((draft) => draft.items) });
    columns.forEach((column, i) => {
      if (isPictures(column)) columns[i] = [];
    });
    const filled = columns.filter((column) => column.length);
    const [first, second] = filled;
    const follow = () => void outer.push(...filled.flat());
    if (filled.length < 2) {
      follow();
      return;
    }

    const lone = first.length === 1 && first[0].kind === "text" ? segmentText(first[0].runs) : "";
    if (filled.length === 2 && MARKER_CELL.test(lone) && second[0].kind === "text") {
      const marker = /\d/.test(lone) ? lone.replace(")", ".") : CHOICE.test(lone) ? lone.replace("◯", "○") : "•";
      second.forEach((draft, i) => isPlain(draft) && Object.assign(draft, { depth: Math.max(context.depth, 1), marker: i ? undefined : marker }));
      outer.push(...second);
      return;
    }
    const table = element.closest("table");
    const data = Boolean(table && !table.querySelector("table") && (table.querySelector("th") || Number(table.getAttribute("border")) > 0));
    const simple = filled.every((column) => (data || column.length === 1) && column.every((draft) => isPlain(draft) && !draft.heading && !this.isButton(draft)));
    if (!simple) {
      follow();
      return;
    }

    const texts = columns.map((column) => (column.length ? (column as TextDraft[]).map((draft) => draft.runs).reduce(withBreak) : []));
    const lengths = texts.filter((runs) => runs.length).map(textLength);
    const { size, small, quote } = first[0] as TextDraft;
    const line = (runs: Run[]) => void outer.push({ kind: "text", runs, size, joins: false, quote, small });
    // A code with one box per character.
    if (lengths.length > 3 && lengths.every((length) => length === 1)) {
      line([{ text: texts.map(segmentText).join(""), size }]);
      return;
    }
    if (!data && texts.every((runs) => !runs.length || isLink(runs))) {
      line(texts.filter((runs) => runs.length).flatMap((runs, i) => (i ? [{ text: "\u2003", size }, ...runs] : runs)));
      return;
    }
    const short = lengths.length <= MAX_COLUMNS && (lengths.every((length) => length <= MAX_CELL)
      || (lengths.length === 2 && lengths[0] <= MAX_LABEL && lengths[1] <= MAX_VALUE));
    if (!data && !short) {
      follow();
      return;
    }
    const head = cells.every((cell) => cell.tagName === "TH") || element.parentElement?.tagName === "THEAD";
    outer.push({ kind: "row", cells: texts, head, table, quote });
  }
}

/** Earlier messages quoted under a reply are left out; a forwarded message is what the mail is about, so it stays whole. */
export function htmlToBody(html: string, limit = BODY_LIMIT, sources: PictureSources = {}): BodyText {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const reader = new Reader(body, limit, sources);
  const context: Context = { mark: {}, size: DEFAULT_SIZE, pre: false, small: false, forwarded: false, quote: 0, depth: 0 };
  reader.walk(body, context);
  reader.flush(context);
  const paragraphs = toBlocks(reader.drafts, (draft) => reader.isButton(draft));
  // Mail made of pictures says nothing else.
  if (!paragraphs.some((paragraph) => paragraphText(paragraph).trim() || (!Array.isArray(paragraph) && paragraph.kind === "pictures"))) paragraphs.push(...[...new Set(reader.pictures)].map((text) => [{ text }]));
  return { paragraphs, truncated: reader.truncated, ...(reader.picturesLeftOut && { picturesLeftOut: true }) };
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
  return { paragraphs: plainBlocks(own.slice(0, limit)), truncated: own.length > limit };
}
