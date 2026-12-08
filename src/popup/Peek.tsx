import { useEffect, useState } from "react";
import { Archive, ArrowLeft, ArrowSquareOut, CaretDown, CaretUp, Check, Clock, Star } from "@phosphor-icons/react";
import { Attachments, Composer } from "./PeekParts.tsx";
import { IconButton, Kbd, SnoozeMenu, Swatch } from "./ui.tsx";
import { useShortcuts } from "./hooks.ts";
import type { PeekPosition, RowAction } from "./useInboxNavigation.ts";
import { callToAction, linkify } from "../gmail/body.ts";
import { gmailUrl } from "../shared/model.ts";
import { fullTime } from "../shared/time.ts";
import type { AccountView, Attachment, Capabilities, Message, MessageBody, Paragraph as ParagraphData } from "../shared/types.ts";
import type { Assist, SummaryEntry } from "../ai/useAssist.ts";

const LEAVE_MS = 160;
const toSegments = (paragraph: ParagraphData) => (typeof paragraph === "string" ? linkify(paragraph) : paragraph);

function Paragraph({ paragraph }: { paragraph: ParagraphData }) {
  const segments = toSegments(paragraph);
  const action = callToAction(segments);
  if (action) {
    return (
      <p className="peek-cta">
        <a className="secondary-btn" href={action.href} target="_blank" rel="noopener noreferrer" title={action.href}>{action.text}</a>
        <span className="peek-cta-host">{action.host}</span>
      </p>
    );
  }
  return (
    <p>
      {segments.map((segment, i) => (segment.href
        ? <a key={i} href={segment.href} target="_blank" rel="noopener noreferrer" title={segment.href}>{segment.text}</a>
        : <span key={i}>{segment.text}</span>))}
    </p>
  );
}

type Body =
  | { state: "loading"; attachments: Attachment[] }
  | { state: "ready"; paragraphs: ParagraphData[]; attachments: Attachment[] }
  /** Only Gmail's preview snippet is available (no loader, or loading failed). */
  | { state: "preview"; paragraphs: ParagraphData[]; attachments: Attachment[] };

type BodyLoader = (message: Message) => Promise<MessageBody>;

function useBody(message: Message, loadBody: BodyLoader | undefined): Body {
  const [loaded, setLoaded] = useState<{ id: string; body: MessageBody | null } | null>(null);
  useEffect(() => {
    if (message.body || !loadBody) return undefined;
    let active = true;
    loadBody(message)
      .then((body) => active && setLoaded({ id: message.id, body }))
      .catch(() => active && setLoaded({ id: message.id, body: null }));
    return () => {
      active = false;
    };
    // Keyed on the id: the Gmail source rebuilds message objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id, loadBody]);

  const attachments = message.attachments ?? [];
  if (message.body) return { state: "ready", paragraphs: message.body, attachments };
  if (!loadBody) return { state: "preview", paragraphs: [message.snippet], attachments };
  if (loaded?.id !== message.id) return { state: "loading", attachments };
  return loaded.body
    ? { state: "ready", paragraphs: loaded.body.paragraphs, attachments: loaded.body.attachments }
    : { state: "preview", paragraphs: [message.snippet], attachments };
}

/** Loads the messages either side in the background, so J and K land on a body that is already there. */
function usePrefetch(current: Message, neighbors: Message[], loadBody: BodyLoader | undefined) {
  useEffect(() => {
    if (!loadBody) return;
    // A failed prefetch is retried, and reported, when the message is opened.
    neighbors.filter((m) => !m.body).forEach((m) => loadBody(m).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.id, loadBody]);
}

function Summary({ entry }: { entry: SummaryEntry }) {
  return (
    <div className="peek-summary" aria-busy={entry.state === "loading"}>
      <p className="peek-summary-label">Summary</p>
      <p className="peek-summary-text">{entry.state === "loading" ? "Summarizing…" : entry.text}</p>
    </div>
  );
}

interface PeekProps {
  message: Message;
  neighbors: Message[];
  account: AccountView | undefined;
  isUnread: boolean;
  position: PeekPosition;
  capabilities: Capabilities;
  snoozeOpen: boolean;
  replyOpen: boolean;
  draft: string;
  loadBody?: BodyLoader;
  assist: Assist;
  onBack: () => void;
  onAct: (kind: RowAction, until?: number) => void;
  onStep: (delta: number) => void;
  onSnoozeMenu: (open: boolean) => void;
  onToggleStar: () => void;
  onReplyOpen: (open: boolean) => void;
  onDraft: (text: string) => void;
  onSend: (text: string) => void;
}

export function Peek({ message, neighbors, account, isUnread, position, capabilities, snoozeOpen, replyOpen, draft, loadBody, assist,
  onBack, onAct, onStep, onSnoozeMenu, onToggleStar, onReplyOpen, onDraft, onSend }: PeekProps) {
  const [leaving, setLeaving] = useState(false);
  const body = useBody(message, loadBody);
  usePrefetch(message, neighbors, loadBody);
  const href = gmailUrl(account, message);
  const starLabel = message.starred ? "Remove star" : "Star";
  const summary = assist.summary(message.id);
  const canAssist = assist.enabled && body.state !== "loading";
  const summarize = () => canAssist && assist.summarize(message, body.paragraphs);
  const suggest = canAssist ? () => assist.suggestReplies(message, body.paragraphs) : undefined;
  useShortcuts({ "shift+s": summarize }, assist.enabled);

  function act(kind: RowAction, until?: number) {
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      onAct(kind, until);
    }, LEAVE_MS);
  }

  return (
    <div className={"peek" + (leaving ? " is-leaving" : "")}>
      <div className="bar">
        <IconButton label="Back to inbox" shortcut="Esc" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <span className="bar-pos">{position.index + 1} of {position.count}</span>
        <IconButton label="Newer message" shortcut="K" disabled={!position.hasPrev} onClick={() => onStep(-1)}><CaretUp size={14} /></IconButton>
        <IconButton label="Older message" shortcut="J" disabled={!position.hasNext} onClick={() => onStep(1)}><CaretDown size={14} /></IconButton>
        <span className="spacer" />
        {capabilities.archive && isUnread && (
          <IconButton label="Archive" shortcut="E" onClick={() => act("archive")}><Archive size={16} /></IconButton>
        )}
        {capabilities.snooze && isUnread && (
          <span className="menu-anchor">
            <IconButton label="Snooze" shortcut="S" aria-expanded={snoozeOpen} onClick={() => onSnoozeMenu(!snoozeOpen)}><Clock size={16} /></IconButton>
            {snoozeOpen && <SnoozeMenu onClose={() => onSnoozeMenu(false)} onPick={(until) => act("snooze", until)} />}
          </span>
        )}
        <IconButton label={starLabel} shortcut="*" aria-pressed={Boolean(message.starred)} className={message.starred ? "is-starred" : ""} onClick={onToggleStar}>
          <Star size={16} weight={message.starred ? "fill" : "regular"} />
        </IconButton>
        <a className="icon-btn" href={href} target="_blank" rel="noreferrer" aria-label="Open in Gmail" title="Open in Gmail (G)">
          <ArrowSquareOut size={16} />
        </a>
      </div>

      <article className="peek-body">
        <h2 className="peek-subject">{message.subject}</h2>
        <div className="peek-sender">
          <div>
            <span className="peek-name">{message.from.name}</span>
            <time dateTime={new Date(message.receivedAt).toISOString()}>{fullTime(message.receivedAt)}</time>
          </div>
          <div className="peek-sender-sub">
            <span className="peek-email">{message.from.email}</span>
            {account && <span className="peek-to" title={account.email}>to <Swatch color={account.color} /> {account.label}</span>}
          </div>
          {message.unsubscribe && (
            <a className="peek-unsub" href={message.unsubscribe} target="_blank" rel="noopener noreferrer" title={message.unsubscribe.replace(/^mailto:/, "")}>
              Unsubscribe
            </a>
          )}
        </div>
        {summary && <Summary entry={summary} />}
        <div className="peek-text" aria-busy={body.state === "loading"}>
          {body.state === "loading" ? (
            <div className="peek-loading" aria-label="Loading message">
              <span className="sk" style={{ width: "92%" }} />
              <span className="sk" style={{ width: "84%" }} />
              <span className="sk" style={{ width: "60%" }} />
            </div>
          ) : (
            body.paragraphs.map((paragraph, i) => <Paragraph key={i} paragraph={paragraph} />)
          )}
          {body.state === "preview" && loadBody && (
            <p className="peek-more">Only the preview could be loaded. <a href={href} target="_blank" rel="noreferrer">Read the full message in Gmail</a>.</p>
          )}
        </div>
        <Attachments attachments={body.attachments} href={href} />
      </article>

      {replyOpen ? (
        <Composer key={message.id} message={message} account={account} onSuggest={suggest} draft={draft} onDraft={onDraft} onSend={onSend} onCancel={() => onReplyOpen(false)} />
      ) : (
        <div className="peek-actions">
          {isUnread ? (
            <button type="button" className="primary-btn" onClick={() => act("read")}>
              <Check size={15} /> Mark as read <Kbd>R</Kbd>
            </button>
          ) : position.hasNext ? (
            <button type="button" className="primary-btn" onClick={() => onStep(1)}>Next message <Kbd>J</Kbd></button>
          ) : (
            <p className="peek-note"><Check size={14} /> Read</p>
          )}
          {assist.enabled && !summary && (
            <button type="button" className="secondary-btn" disabled={!canAssist} onClick={summarize} title="Summarize (Shift+S)">Summarize</button>
          )}
          <button type="button" className="secondary-btn" onClick={() => onReplyOpen(true)} title="Reply (Shift+R)">
            {draft ? "Continue reply" : "Reply"}
          </button>
        </div>
      )}
    </div>
  );
}
