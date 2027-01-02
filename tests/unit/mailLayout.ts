/** Writes what was read from a message as one line per part, each with its kind, so tests can compare the layout. */
import { paragraphText } from "../../src/shared/paragraphs.ts";
import type { Block, Segment } from "../../src/shared/types.ts";

export type Part = Segment[] | Block;
const withLinks = (segments: Segment[]) => segments.map((s) => (s.href ? `[${s.text}](${s.href})` : s.text)).join("");
export const show = (parts: Part[]) => parts.map((part) => (Array.isArray(part) ? withLinks(part) : "segments" in part ? withLinks(part.segments) : paragraphText(part)));
export const layout = (parts: Part[]) => parts.map((part) => {
  if (Array.isArray(part)) return "p " + withLinks(part);
  const { kind, quote } = part;
  const detail = kind === "item" ? part.depth + (part.marker ?? "") : kind === "heading" ? part.level : kind === "text" && part.small ? "small" : "";
  return `${quote ? ">".repeat(quote) + " " : ""}${kind}${detail} ${show([part])[0]}`.trim();
});
