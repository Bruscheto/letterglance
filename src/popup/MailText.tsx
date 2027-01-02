import { useEffect, useEffectEvent, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { callToAction, linkify, shownText } from "../gmail/links.ts";
import { segmentText } from "../shared/paragraphs.ts";
import type { Block, Paragraph, Picture, PictureAttachment, Segment } from "../shared/types.ts";

const AMOUNT = /^[-+−(]?\s?(?:[A-Z]{2,3}\s?)?[$€£¥₹]?\s?\d[\d.,\s]*(?:%|\s?[A-Z]{3}|元)?\)?$/;

function Text({ segment }: { segment: Segment }) {
  let text: ReactNode = shownText(segment);
  if (segment.code) text = <code>{text}</code>;
  if (segment.strike) text = <s>{text}</s>;
  if (segment.italic) text = <em>{text}</em>;
  if (segment.bold) text = <strong>{text}</strong>;
  return segment.href ? <a href={segment.href} target="_blank" rel="noopener noreferrer" title={segment.href}>{text}</a> : text;
}

const Texts = ({ segments }: { segments: Segment[] }) => segments.map((segment, i) => <Text key={i} segment={segment} />);

function Table({ rows, head }: Extract<Block, { kind: "table" }>) {
  const body = head ? rows.slice(1) : rows;
  const amounts = rows[0].map((_, column) => column > 0 && body.every((row) => !row[column]?.length || AMOUNT.test(segmentText(row[column].filter((segment) => !segment.strike)).trim())));
  const cell = (column: number) => (amounts[column] ? "is-amount" : undefined);
  return (
    <div className="mail-table">
      <table className={rows[0].length === 2 && !head ? "is-pairs" : undefined}>
        {head && <thead><tr>{rows[0].map((segments, i) => <th key={i} scope="col" dir="auto" className={cell(i)}><Texts segments={segments} /></th>)}</tr></thead>}
        <tbody>
          {body.map((row, i) => <tr key={i}>{row.map((segments, j) => <td key={j} dir="auto" className={cell(j)}><Texts segments={segments} /></td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export type PictureLoader = (picture: PictureAttachment) => Promise<string>;

/** One picture of the message. If it can't be shown, its description takes its place. */
function MailPicture({ picture, load }: { picture: Picture; load?: PictureLoader }) {
  const { attachment, alt, href, width, height } = picture;
  const [src, setSrc] = useState(picture.src);
  const [failed, setFailed] = useState(false);
  const request = useEffectEvent((id: PictureAttachment) => load?.(id));
  const id = attachment?.id;
  const type = attachment?.type;
  useEffect(() => {
    if (!id || !type) return undefined;
    let active = true;
    request({ id, type })?.then((url) => active && setSrc(url), () => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [id, type]);
  if (failed && !alt) return null;
  if (!failed && !src) return <span className="mail-picture sk" />;
  const content = failed ? alt : <img src={src} alt={alt} width={width} height={height} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  return href
    ? <a className="mail-picture" href={href} target="_blank" rel="noopener noreferrer" title={href}>{content}</a>
    : <span className="mail-picture">{content}</span>;
}

function Part({ part, load }: { part: Paragraph; load?: PictureLoader }) {
  const segments = typeof part === "string" ? linkify(part) : part;
  if (Array.isArray(segments)) {
    const action = callToAction(segments);
    if (!action) return <p dir="auto"><Texts segments={segments} /></p>;
    return (
      <p className="peek-cta">
        <a className="secondary-btn" href={action.href} target="_blank" rel="noopener noreferrer" title={action.href}>{action.text}</a>
        <span className="peek-cta-host">{action.host}</span>
      </p>
    );
  }
  switch (segments.kind) {
    case "heading": {
      const Heading = segments.level === 1 ? "h3" : "h4";
      return <Heading dir="auto"><Texts segments={segments.segments} /></Heading>;
    }
    case "table": return <Table {...segments} />;
    case "pre": return <pre>{segments.text}</pre>;
    case "rule": return <hr />;
    case "pictures": return <div className="mail-pictures">{segments.items.map((picture, i) => <MailPicture key={i} picture={picture} load={load} />)}</div>;
    case "item": return (
      <div role="listitem" className="mail-item" style={{ "--depth": segments.depth } as CSSProperties}>
        <span className="mail-marker">{segments.marker}</span>
        <p dir="auto"><Texts segments={segments.segments} /></p>
      </div>
    );
    default: return <p dir="auto" className={segments.small ? "mail-small" : undefined}><Texts segments={segments.segments} /></p>;
  }
}

type Group = { kind: "one" | "list" | "quote"; parts: Paragraph[] };

const blockOf = (part: Paragraph): Block | null => (typeof part === "string" || Array.isArray(part) ? null : part);

/** Puts neighboring list items in one list, and neighboring quoted parts in one quote. */
function groupParts(parts: Paragraph[], quote: number): Group[] {
  const groups: Group[] = [];
  for (const part of parts) {
    const block = blockOf(part);
    const kind = (block?.quote ?? 0) > quote ? "quote" : block?.kind === "item" ? "list" : "one";
    const last = groups.at(-1);
    if (last && kind !== "one" && last.kind === kind) last.parts.push(part);
    else groups.push({ kind, parts: [part] });
  }
  return groups;
}

/** A message's text, laid out in the popup's own type whatever the mail's styles were. */
export function MailText({ paragraphs, load, quote = 0 }: { paragraphs: Paragraph[]; load?: PictureLoader; quote?: number }) {
  return groupParts(paragraphs, quote).map(({ kind, parts }, i) => {
    if (kind === "quote") return <blockquote key={i}><MailText paragraphs={parts} load={load} quote={quote + 1} /></blockquote>;
    if (kind === "list") return <div key={i} role="list" className="mail-list">{parts.map((part, j) => <Part key={j} part={part} load={load} />)}</div>;
    return <Part key={i} part={parts[0]} load={load} />;
  });
}
