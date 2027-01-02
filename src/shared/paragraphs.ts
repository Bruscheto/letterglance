import type { Paragraph, Segment } from "./types.ts";

export const segmentText = (segments: Segment[]): string => segments.map((segment) => segment.text).join("");

/** A part of a message as plain text, for Assist and for finding codes. */
export function paragraphText(paragraph: Paragraph): string {
  if (typeof paragraph === "string") return paragraph;
  if (Array.isArray(paragraph)) return segmentText(paragraph);
  switch (paragraph.kind) {
    case "table": return paragraph.rows.map((row) => row.map(segmentText).filter(Boolean).join("\t")).join("\n");
    case "pre": return paragraph.text;
    case "rule": case "pictures": return "";
    case "item": return (paragraph.marker ? paragraph.marker + " " : "") + segmentText(paragraph.segments);
    default: return segmentText(paragraph.segments);
  }
}
