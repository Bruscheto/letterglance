import { useEffect, useState } from "react";
import { Archive, ArrowLeft, ArrowSquareOut, CaretDown, CaretUp, Check, Clock, Paperclip } from "@phosphor-icons/react";
import { IconButton, Kbd, SnoozeMenu, Swatch } from "./ui.tsx";
import type { PeekPosition, RowAction } from "./useInboxNavigation.ts";
import { callToAction, linkify } from "../gmail/body.ts";
import { gmailUrl } from "../shared/model.ts";
import { fullTime } from "../shared/time.ts";
import type { AccountView, Capabilities, Message, Paragraph as ParagraphData, SnoozeOptionId } from "../shared/types.ts";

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
  | { state: "loading" }
  | { state: "ready"; paragraphs: ParagraphData[] }
  /** Only Gmail's preview snippet is available (no loader, or loading failed). */
  | { state: "preview"; paragraphs: ParagraphData[] };

type BodyLoader = (message: Message) => Promise<ParagraphData[]>;

function useBody(message: Message, loadBody: BodyLoader | undefined): Body {
  const [loaded, setLoaded] = useState<{ id: string; paragraphs: ParagraphData[] | null } | null>(null);
  useEffect(() => {
    if (message.body || !loadBody) return undefined;
    let active = true;
    loadBody(message)
      .then((paragraphs) => active && setLoaded({ id: message.id, paragraphs }))
      .catch(() => active && setLoaded({ id: message.id, paragraphs: null }));
    return () => {
      active = false;
    };
    // Keyed on the id: the Gmail source rebuilds message objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id, loadBody]);

  if (message.body) return { state: "ready", paragraphs: message.body };
  if (!loadBody) return { state: "preview", paragraphs: [message.snippet] };
  if (loaded?.id !== message.id) return { state: "loading" };
  return loaded.paragraphs ? { state: "ready", paragraphs: loaded.paragraphs } : { state: "preview", paragraphs: [message.snippet] };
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

interface PeekProps {
  message: Message;
  neighbors: Message[];
  account: AccountView | undefined;
  isUnread: boolean;
  position: PeekPosition;
  capabilities: Capabilities;
  snoozeOpen: boolean;
  loadBody?: BodyLoader;
  onBack: () => void;
  onAct: (kind: RowAction, option?: SnoozeOptionId) => void;
  onStep: (delta: number) => void;
  onSnoozeMenu: (open: boolean) => void;
}

export function Peek({ message, neighbors, account, isUnread, position, capabilities, snoozeOpen, loadBody, onBack, onAct, onStep, onSnoozeMenu }: PeekProps) {
  const [leaving, setLeaving] = useState(false);
  const body = useBody(message, loadBody);
  usePrefetch(message, neighbors, loadBody);
  const href = gmailUrl(account, message);

  function act(kind: RowAction, option?: SnoozeOptionId) {
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      onAct(kind, option);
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
            {snoozeOpen && <SnoozeMenu onClose={() => onSnoozeMenu(false)} onPick={(option) => act("snooze", option)} />}
          </span>
        )}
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
        </div>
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
        {message.attachment && (
          <a className="attachment" href={href} target="_blank" rel="noreferrer">
            <Paperclip size={14} /> {message.attachment}
          </a>
        )}
      </article>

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
        <a className="secondary-btn" href={href} target="_blank" rel="noreferrer">Reply in Gmail</a>
      </div>
    </div>
  );
}
