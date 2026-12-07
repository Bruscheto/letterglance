import { useEffect, useState } from "react";
import { Archive, ArrowLeft, ArrowSquareOut, CaretDown, CaretUp, Check, Clock, Paperclip } from "@phosphor-icons/react";
import { IconButton, Kbd, SnoozeMenu, Swatch } from "./ui.jsx";
import { fullTime } from "./time.js";
import { gmailUrl } from "./model.js";
import { callToAction, linkify } from "../mailBody.js";

// Mock bodies are plain strings; Gmail bodies arrive as segment arrays.
const toSegments = (paragraph) => (typeof paragraph === "string" ? linkify(paragraph) : paragraph);

function Paragraph({ paragraph }) {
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

// Fetches the full text when the message only has Gmail's preview snippet.
function useBody(message, loadBody) {
  const [state, setState] = useState({ id: null, paragraphs: null, failed: false });
  useEffect(() => {
    if (message.body || !loadBody) return undefined;
    let active = true;
    loadBody(message)
      .then((paragraphs) => active && setState({ id: message.id, paragraphs, failed: false }))
      .catch(() => active && setState({ id: message.id, paragraphs: null, failed: true }));
    return () => {
      active = false;
    };
    // Keyed on the id: the Gmail adapter rebuilds message objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id, loadBody]);
  if (message.body) return { paragraphs: message.body, loading: false, partial: false };
  const mine = state.id === message.id;
  if (!loadBody || (mine && state.failed)) return { paragraphs: [message.snippet], loading: false, partial: true };
  return mine ? { paragraphs: state.paragraphs, loading: false, partial: false } : { paragraphs: null, loading: true, partial: false };
}

export function Peek({ message, account, isUnread, position, capabilities, snoozeOpen, loadBody, onBack, onAct, onStep, onSnoozeMenu }) {
  const [leaving, setLeaving] = useState(false);
  const { paragraphs, loading, partial } = useBody(message, loadBody);
  const href = gmailUrl(account, message);

  function act(kind, option) {
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      onAct(kind, option);
    }, 160);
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
        <div className="peek-text" aria-busy={loading}>
          {loading ? (
            <div className="peek-loading" aria-label="Loading message">
              <span className="sk" style={{ width: "92%" }} />
              <span className="sk" style={{ width: "84%" }} />
              <span className="sk" style={{ width: "60%" }} />
            </div>
          ) : (
            paragraphs.map((paragraph, i) => <Paragraph key={i} paragraph={paragraph} />)
          )}
          {partial && (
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
