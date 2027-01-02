/** Lays out plain-text mail: undoes hard line wraps and recognizes lists, separators, aligned columns and signatures. */
import { linkify } from "./links.ts";
import type { Block, Segment } from "../shared/types.ts";

const MARKER = /^(\s*)([-*•‣▪●◦·]|\d{1,2}[.)])\s+(?=\S)/;
const SEPARATOR = /^\s*([-=_*~—─])(?:\s?\1){4,}\s*$/;
const COLUMNS = /\S(?: {3,}|\t+)\S|[│┃║┌└├]/;
const CJK = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;
/** Mail programs wrap between these widths. A longer line means that the sender's program didn't wrap. */
const MIN_WRAP = 60;
const MAX_WRAP = 90;
const MAX_DEPTH = 3;
const MAX_SIGNATURE = 500;

/** The column a message was wrapped at, or 0. Lines holding a URL can't be wrapped, so they don't count. */
function wrapWidth(lines: string[]): number {
  const width = lines.reduce((max, line) => (line.includes("://") ? max : Math.max(max, line.trimEnd().length)), 0);
  return width >= MIN_WRAP && width <= MAX_WRAP ? width : 0;
}

/** Joins a line to the next where the next word wouldn't have fit, which is where a mail program breaks. */
function unwrap(lines: string[], width: number): string[] {
  const joined: string[] = [];
  let previous = "";
  for (const line of lines) {
    const word = line.match(/^\S+/)?.[0] ?? "";
    const wrapped = width > 0 && word !== "" && !/^[>|]/.test(line) && !MARKER.test(line) && !CJK.test(previous + word)
      && previous.length >= width / 2 && previous.length + 1 + word.length > width;
    if (wrapped) joined[joined.length - 1] += " " + line;
    else joined.push(line);
    previous = line;
  }
  return joined;
}

function listBlocks(lines: string[], width: number): (Segment[] | Block)[] {
  const blocks: (Segment[] | Block)[] = [];
  const indents = [...new Set(lines.flatMap((line) => line.match(MARKER)?.[1].length ?? []))].sort((a, b) => a - b);
  const before: string[] = [];
  const items: { depth: number; marker: string; lines: string[] }[] = [];
  for (const line of lines) {
    const match = line.match(MARKER);
    if (match) {
      const marker = /\d/.test(match[2]) ? match[2].replace(")", ".") : "•";
      items.push({ depth: Math.min(indents.indexOf(match[1].length) + 1, MAX_DEPTH), marker, lines: [line.slice(match[0].length)] });
    } else (items.at(-1)?.lines ?? before).push(line.trim());
  }
  if (before.length) blocks.push(linkify(unwrap(before, width).join("\n")));
  for (const { lines: own, ...item } of items) blocks.push({ kind: "item", ...item, segments: linkify(own.join(width ? " " : "\n")) });
  return blocks;
}

export function plainBlocks(text: string): (Segment[] | Block)[] {
  const end = text.search(/^-- ?$/m);
  // What follows a long way after the mark, such as a forwarded message, is not a signature.
  const signed = end > 0 && text.length - end <= MAX_SIGNATURE;
  const body = signed ? text.slice(0, end) : text;
  const width = wrapWidth(text.split("\n"));
  const groups = body.split(/\n(?:[^\S\n]*\n)+/).map((group) => group.split("\n").map((line) => line.trimEnd()));
  const blocks: (Segment[] | Block)[] = [];
  const startsItem = (group: string[] | undefined) => MARKER.test(group?.[0] ?? "");
  groups.forEach((group, i) => {
    let run: string[] = [];
    const flush = () => {
      const lines = run.filter((line) => line.trim());
      run = [];
      if (!lines.length) return;
      const markers = lines.filter((line) => MARKER.test(line)).length;
      if (markers > 1 || (markers === 1 && startsItem(lines) && (startsItem(groups[i - 1]) || startsItem(groups[i + 1])))) blocks.push(...listBlocks(lines, width));
      else if (lines.filter((line) => COLUMNS.test(line.trim())).length > 1) blocks.push({ kind: "pre", text: lines.join("\n") });
      else blocks.push(linkify(unwrap(lines.map((line) => line.trim()), width).join("\n")));
    };
    for (const line of group) {
      if (!SEPARATOR.test(line)) {
        run.push(line);
        continue;
      }
      flush();
      if (blocks.length) blocks.push({ kind: "rule" });
    }
    flush();
  });
  const last = signed ? text.slice(end).replace(/^-- ?/, "").trim() : "";
  if (last) blocks.push({ kind: "text", small: true, segments: linkify(last) });
  while (blocks.length && isRule(blocks[blocks.length - 1])) blocks.pop();
  return blocks.filter((block, i) => !isRule(block) || !isRule(blocks[i - 1]));
}

const isRule = (block: Segment[] | Block | undefined): boolean => Boolean(block && !Array.isArray(block) && block.kind === "rule");
