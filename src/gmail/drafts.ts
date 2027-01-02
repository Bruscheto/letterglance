/** The paragraphs and table rows read from mail HTML, and how they become the blocks that the popup shows. */
import { DEFAULT_SIZE } from "./mailStyle.ts";
import { segmentText } from "../shared/paragraphs.ts";
import type { Block, Picture, Segment } from "../shared/types.ts";

/** Invisible characters that pad a preheader, where one alone can be part of a word or an emoji, and ones that reorder text. */
const FILLER = /(?:[\u034f\u00ad\u200b-\u200f\u2060\ufeff]\s*){2,}|[\u034f\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/g;
/** How Gmail (in any language) and Apple Mail introduce a forwarded message. Outlook's "Original Message" line also starts replies. */
export const FORWARDED = /^\s*(-{5,}(?!\s*Original Message)|Begin forwarded message\b|开始转发的(邮件|信息)|下面是被转发的邮件)/i;
export const FORWARDED_LINE = /^(-{5,} ?(?!Original Message)[^\n-]+ ?-{5,}|Begin forwarded message:|开始转发的(邮件|信息)[:：]|下面是被转发的邮件[:：])\s*$/im;
const HEADING_RATIO = 1.25;
const TITLE_RATIO = 1.6;
const SMALL_RATIO = 0.87;
const SMALL_SIZE = 13;
/** When more of a message than this is bold or a heading, that is its look and not emphasis. */
export const EMPHASIS_SHARE = 0.6;
const MAX_HEADING = 140;
const MAX_WEIGHT = 200;
/** With more links than this on lines of their own, none of them is the one thing to do. */
const MAX_LONE_LINKS = 3;
/** Large text that is a whole sentence of this length is a paragraph. */
const MAX_LARGE_SENTENCE = 80;
/** From this many addresses on lines of their own, such as a guest list, they follow one another instead. */
const MIN_ADDRESSES = 6;
/** A check mark or star that stands alone above the line it belongs to. */
const LONE_MARK = /^[★☆✓✔✅•●]$/;
/** How pictures are described for people who can't see them, rather than what is written on them. */
const DESCRIPTION = /^(an? )?(\w+ )?(photo|image|picture|screenshot|illustration|graphic) (of|for|showing)\b/i;
/** How the part of a mailing that the law asks for begins. */
const FOOTER = /^\s*(©|\(c\)|copyright\b)|\b(receiving|received) this (e-?mail|message|newsletter)\b|\b(e-?mail|message) was sent (to|by)\b|您?收到(这封|此)邮件/i;
const UNSUBSCRIBE = /unsubscribe|opt.?out|退订|取消订阅/i;
/** Terms as long as this, with an asterisk or the word itself, belong to the footer below them. */
const MIN_TERMS = 200;
const LINE = /^([-=_*~—─])(?:\s?\1){2,}$/;

export type Mark = Omit<Segment, "text">;
export interface Run extends Segment {
  size: number;
  /** It is a linked picture's description. */
  picture?: boolean;
}

export interface TextDraft {
  kind: "text";
  runs: Run[];
  size: number;
  /** Nothing separates it from the draft before but a line break. */
  joins: boolean;
  quote: number;
  small: boolean;
  heading?: 1 | 2;
  depth?: number;
  marker?: string;
}
export interface RowDraft { kind: "row"; cells: Run[][]; head: boolean; table: Element | null; quote: number }
export interface PicturesDraft { kind: "pictures"; items: Picture[]; quote: number }
export type Draft = TextDraft | RowDraft | { kind: "pre"; text: string; quote: number } | { kind: "rule"; quote: number } | PicturesDraft;

export const textLength = (runs: Segment[]): number => runs.reduce((sum, run) => sum + run.text.length, 0);
export const sameSize = (a: number, b: number): boolean => Math.abs(a - b) <= 0.15 * Math.max(a, b);

export const sameMark = (a: Segment, b: Segment): boolean =>
  a.href === b.href && a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.code === b.code;

/** Collapses spaces, drops empty runs and joins those that look the same. */
export function tidy(runs: Run[]): Run[] {
  const tidied: Run[] = [];
  for (const run of runs) {
    const previous = tidied.at(-1);
    let text = run.text.replace(FILLER, "").replace(/[^\S\n]+/g, " ");
    if (!previous || /\s$/.test(previous.text)) text = text.replace(/^ +/, "");
    if (!text) continue;
    // Links in a menu are set apart by padding, which leaves no space in the text.
    if (previous?.href && run.href && previous.href !== run.href && /\w$/.test(previous.text) && /^\w/.test(text)) tidied.push({ text: "\u2003", size: run.size });
    const last = tidied.at(-1);
    if (last && sameMark(last, run)) last.text += text;
    else tidied.push({ ...run, text });
  }
  const last = tidied.at(-1);
  if (last) last.text = last.text.trimEnd();
  if (last && !last.text) tidied.pop();
  return tidied;
}

/** Cuts runs at their line breaks. */
export function toLines(runs: Run[]): Run[][] {
  const lines: Run[][] = [[]];
  for (const run of runs) {
    run.text.split("\n").forEach((text, i) => {
      if (i) lines.push([]);
      lines[lines.length - 1].push({ ...run, text });
    });
  }
  return lines;
}

export const withBreak = (runs: Run[], next: Run[]): Run[] => {
  const last = runs[runs.length - 1];
  const first = next[0];
  if (sameMark(last, first)) return [...runs.slice(0, -1), { ...last, text: last.text + "\n" + first.text }, ...next.slice(1)];
  // The line break stays out of a link where it can.
  return last.href && !first.href
    ? [...runs, { ...first, text: "\n" + first.text }, ...next.slice(1)]
    : [...runs.slice(0, -1), { ...last, text: last.text + "\n" }, ...next];
};

export const largest = (runs: Run[]): number => runs.reduce((max, run) => (run.text.trim() ? Math.max(max, run.size) : max), 0);
export const isLink = (runs: Segment[]): boolean => runs.length > 0 && runs.every((run) => run.href || !run.text.trim());
/** One link and nothing else. */
export const onlyLink = (draft: Draft): boolean =>
  draft.kind === "text" && draft.marker === undefined && draft.depth === undefined && isLink(draft.runs) && draft.runs.every((run) => run.href === draft.runs[0].href);
export const isPlain = (draft: Draft): draft is TextDraft => draft.kind === "text" && !draft.depth;

/** The text size most of the message uses. */
function mainSize(drafts: Draft[]): number {
  const counts = new Map<number, number>();
  for (const draft of drafts) {
    for (const run of draft.kind === "text" ? draft.runs : draft.kind === "row" ? draft.cells.flat() : []) {
      // A long legal notice at the end doesn't outweigh a short message.
      counts.set(run.size, (counts.get(run.size) ?? 0) + Math.min(run.text.length, MAX_WEIGHT));
    }
  }
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [DEFAULT_SIZE, 0])[0];
}

/** Joins the lines of mail that puts each one in an element of its own. */
function joinLines(drafts: Draft[]): Draft[] {
  const joined: Draft[] = [];
  for (const draft of drafts) {
    const previous = joined.at(-1);
    if (draft.kind === "text" && previous?.kind === "text" && draft.joins && draft.depth === previous.depth && draft.quote === previous.quote
      && draft.small === previous.small && !draft.heading && !previous.heading && sameSize(draft.size, previous.size)
      && !onlyLink(draft) && !onlyLink(previous) && !FORWARDED_LINE.test(segmentText(previous.runs)) && !FORWARDED.test(segmentText(draft.runs))) {
      previous.runs = withBreak(previous.runs, draft.runs);
    } else joined.push(draft);
  }
  return joined;
}

const clean = (runs: Run[], plain: boolean): Segment[] => runs.reduce<Segment[]>((segments, { size: _, picture: _picture, ...run }) => {
  const segment = Object.fromEntries(Object.entries(run).filter(([key, value]) => value !== undefined && !(plain && key === "bold"))) as unknown as Segment;
  const last = segments.at(-1);
  if (last && sameMark(last, segment)) last.text += segment.text;
  else segments.push(segment);
  return segments;
}, []);

/** The rows of one table, or of several one-row tables that share their columns, without the columns that only make room. */
function tableBlock(rows: RowDraft[], plain: boolean): Block {
  const width = Math.max(...rows.map((row) => row.cells.length));
  const used = Array.from({ length: width }, (_, i) => i).filter((i) => rows.some((row) => row.cells[i]?.length));
  const cells = rows.map((row) => used.map((i) => clean(row.cells[i] ?? [], plain || row.head)));
  return { kind: "table", rows: cells, ...(rows[0].head && rows.length > 1 && { head: true }) };
}

const filledCells = (row: RowDraft): number => row.cells.filter((cell) => cell.length).length;

/** A linked picture is often described with the words beside it. */
function dropRepeats(drafts: Draft[]): Draft[] {
  const start = (draft: Draft) => (draft.kind === "text" ? segmentText(draft.runs).toLowerCase().slice(0, 20) : "");
  const said = new Set(drafts.map((draft) => (draft.kind === "text" && draft.runs.every((run) => run.picture) ? "" : start(draft))));
  return drafts.filter((draft) => draft.kind !== "text" || !draft.runs.every((run) => run.picture) || !said.has(start(draft)));
}

const isAddress = (draft: Draft): draft is TextDraft => onlyLink(draft) && Boolean((draft as TextDraft).runs[0].href?.startsWith("mailto:"));

function joinAddresses(drafts: Draft[]): Draft[] {
  const joined: Draft[] = [];
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    let end = i;
    while (end < drafts.length && isAddress(drafts[end]) && drafts[end].quote === draft.quote) end++;
    if (!isAddress(draft) || end - i < MIN_ADDRESSES) {
      joined.push(draft);
      continue;
    }
    const all = drafts.slice(i, end) as TextDraft[];
    joined.push({ ...draft, runs: all.flatMap(({ runs, size }, at) => (at ? [{ text: ", ", size }, ...runs] : runs)) });
    i = end - 1;
  }
  return joined;
}

const hasLink = (draft: Draft | undefined): boolean =>
  draft?.kind === "text" && draft.runs.some((run) => run.href && !run.picture);

/** The description of a linked picture says nothing more when the link beside it has words of its own. */
const dropDescriptions = (drafts: Draft[]): Draft[] =>
  drafts.filter((draft, i) => !(draft.kind === "text" && draft.runs.every((run) => run.picture) && DESCRIPTION.test(segmentText(draft.runs))
    && (hasLink(drafts[i - 1]) || hasLink(drafts[i + 1]))));

/** Puts a mark drawn above a line in front of it, as in a list. */
function joinMarks(drafts: Draft[]): Draft[] {
  return drafts.flatMap((draft, i) => {
    const marks = (mark: Draft | undefined, line: Draft | undefined): boolean => Boolean(mark && line && isPlain(mark) && isPlain(line)
      && LONE_MARK.test(segmentText(mark.runs)) && !LONE_MARK.test(segmentText(line.runs)) && !line.heading && mark.quote === line.quote);
    if (marks(draft, drafts[i + 1])) return [];
    return marks(drafts[i - 1], draft) ? [{ ...draft, depth: 1, marker: segmentText((drafts[i - 1] as TextDraft).runs) } as Draft] : [draft];
  });
}

/** Sets apart the lines that senders draw with characters. */
const drawnLines = (drafts: Draft[]): Draft[] =>
  drafts.map((draft) => (isPlain(draft) && LINE.test(segmentText(draft.runs)) ? { kind: "rule", quote: draft.quote } : draft));

/** Where the footer of a mailing starts: in its second half, with no heading after it. */
function footerStart(drafts: Draft[], isHeading: (draft: TextDraft) => boolean): number {
  const text = (draft: Draft) => (draft.kind === "text" ? segmentText(draft.runs) : "");
  const starts = (draft: Draft) => FOOTER.test(text(draft)) || (draft.kind === "text" && draft.runs.some((run) => run.href && UNSUBSCRIBE.test(run.text)));
  const afterHeading = drafts.findLastIndex((draft) => draft.kind === "text" && isHeading(draft)) + 1;
  const from = Math.max(afterHeading, Math.ceil(drafts.length / 2), 1);
  let start = drafts.findIndex((draft, i) => i >= from && starts(draft));
  if (start < 0) return drafts.length;
  while (start > Math.max(afterHeading, 1) && text(drafts[start - 1]).length > MIN_TERMS && /^\s*\*|\bterms\b/i.test(text(drafts[start - 1]))) start--;
  return start;
}

export function toBlocks(all: Draft[], isButton: (draft: Draft) => boolean): (Segment[] | Block)[] {
  const drafts = joinAddresses(joinLines(joinMarks(drawnLines(dropDescriptions(dropRepeats(all))))));
  const main = mainSize(drafts);
  const texts = drafts.filter((draft) => draft.kind === "text");
  const total = texts.reduce((sum, draft) => sum + textLength(draft.runs), 0);
  const share = (picked: Run[]) => total > 0 && textLength(picked) / total > EMPHASIS_SHARE;
  const plain = share(texts.flatMap((draft) => draft.runs.filter((run) => run.bold)));
  const styled = (draft: TextDraft): 1 | 2 | undefined => {
    const length = textLength(draft.runs);
    if (draft.depth || draft.small || onlyLink(draft) || length > MAX_HEADING) return undefined;
    if (draft.heading) return draft.size >= main * SMALL_RATIO ? draft.heading : undefined;
    if (draft.size < main * HEADING_RATIO) return undefined;
    if (draft.size >= main * TITLE_RATIO) return 1;
    return length > MAX_LARGE_SENTENCE && /[.。]$/.test(segmentText(draft.runs)) ? undefined : 2;
  };
  const noHeadings = texts.length > 1 && share(texts.filter(styled).flatMap((draft) => draft.runs));
  const footer = footerStart(drafts, (draft) => !noHeadings && Boolean(styled(draft)));
  const anyButton = drafts.some(isButton) || drafts.filter(onlyLink).length > MAX_LONE_LINKS;

  const blocks: (Segment[] | Block)[] = [];
  const quoted = (block: Block, quote: number) => blocks.push(quote ? { ...block, quote } : block);
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    if (draft.kind === "rule") {
      const last = blocks.at(-1);
      if (last && i < drafts.length - 1 && (Array.isArray(last) || last.kind !== "rule")) quoted({ kind: "rule" }, draft.quote);
    } else if (draft.kind === "pre") quoted({ kind: "pre", text: draft.text }, draft.quote);
    else if (draft.kind === "pictures") quoted({ kind: "pictures", items: draft.items }, draft.quote);
    else if (draft.kind === "row") {
      const rows = [draft];
      for (let next = drafts[i + 1]; next?.kind === "row" && next.quote === draft.quote
        && (next.table === draft.table || (filledCells(next) === filledCells(draft) && !next.head)); next = drafts[i + 1]) {
        rows.push(next);
        i++;
      }
      // Spacer columns differ between tables, so rows of different tables are lined up by their text.
      const same = rows.every((row) => row.table === draft.table);
      quoted(tableBlock(same ? rows : rows.map((row) => ({ ...row, cells: row.cells.filter((cell) => cell.length) })), plain), draft.quote);
    } else {
      const level = noHeadings ? undefined : styled(draft);
      const segments = clean(draft.runs, plain || Boolean(level) || isLink(draft.runs));
      const small = draft.small || i >= footer || FORWARDED_LINE.test(segmentText(segments).split("\n")[0]) || (draft.size <= main * SMALL_RATIO && draft.size <= SMALL_SIZE);
      // Among buttons, or next to other links, a link on a line of its own is not what the message asks for.
      const minor = onlyLink(draft) && !isButton(draft)
        && (anyButton || (i === drafts.length - 1 && drafts.slice(0, i).some(onlyLink)) || [drafts[i - 1], drafts[i + 1]].some((near) => near && onlyLink(near)));
      if (draft.depth) quoted({ kind: "item", segments, depth: draft.depth, ...(draft.marker && { marker: draft.marker }) }, draft.quote);
      else if (level) quoted({ kind: "heading", segments, level }, draft.quote);
      else if (small && !isButton(draft)) quoted({ kind: "text", segments, small: true }, draft.quote);
      else if (minor || draft.quote) quoted({ kind: "text", segments }, draft.quote);
      else blocks.push(segments);
    }
  }
  return blocks;
}

