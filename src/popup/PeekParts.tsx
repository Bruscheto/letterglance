import { useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { Paperclip } from "@phosphor-icons/react";
import { Kbd } from "./ui.tsx";
import { fileSize } from "../shared/model.ts";
import { withSignature } from "../shared/signature.ts";
import type { AccountView, Attachment, Message } from "../shared/types.ts";

/** Attachment names and sizes; each opens the message in Gmail, where it can be previewed or downloaded. */
export function Attachments({ attachments, href }: { attachments: Attachment[]; href: string }) {
  if (!attachments.length) return null;
  return (
    <ul className="attachments" aria-label="Attachments">
      {attachments.map((attachment, i) => (
        <li key={i}>
          <a className="attachment" href={href} target="_blank" rel="noreferrer" title={`Open ${attachment.name} in Gmail`}>
            <Paperclip size={14} aria-hidden="true" />
            <span className="attachment-name">{attachment.name}</span>
            {attachment.size ? <span className="attachment-size">{fileSize(attachment.size)}</span> : null}
          </a>
        </li>
      ))}
    </ul>
  );
}

const SEND_KEYS = /Mac/i.test(navigator.platform) ? "⌘↵" : "Ctrl ↵";

interface ComposerProps {
  message: Message;
  account: AccountView | undefined;
  draft: string;
  onDraft: (text: string) => void;
  onSend: (text: string) => void;
  onCancel: () => void;
  /** Asks Assist for short replies; absent while Assist is off. */
  onSuggest?: () => Promise<string[] | null>;
}

/** The account's Gmail signature, read-only under the reply box, exactly as it will end the reply. */
function Signature({ text }: { text: string | undefined }) {
  if (!text?.trim()) return null;
  return (
    <div className="composer-signature" role="note" aria-label="Signature, added when sent" title="Your Gmail signature, added when sent">
      {withSignature("", text).trimStart()}
    </div>
  );
}

/** A plain-text reply in the same thread. Esc closes it and keeps the draft; Cmd/Ctrl+Enter sends. */
export function Composer({ message, account, draft, onDraft, onSend, onCancel, onSuggest }: ComposerProps) {
  const canSend = draft.trim().length > 0;
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  async function suggest() {
    if (!onSuggest || suggesting) return;
    setSuggesting(true);
    setSuggestions(await onSuggest());
    setSuggesting(false);
  }

  function pick(text: string) {
    onDraft(text);
    setSuggestions(null);
    textRef.current?.focus();
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (canSend) onSend(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      <p className="composer-to">
        To <span className="composer-name">{message.from.name}</span>
        {account?.email && <span className="composer-from">from {account.email}</span>}
      </p>
      {suggestions && (
        <div className="suggestions" role="group" aria-label="Suggested replies">
          {suggestions.map((text) => (
            <button key={text} type="button" className="suggestion" onClick={() => pick(text)}>{text}</button>
          ))}
        </div>
      )}
      <textarea ref={textRef} className="composer-text" autoFocus rows={4} value={draft} placeholder="Write a reply"
        aria-label={`Reply to ${message.from.name}`} onChange={(e) => onDraft(e.target.value)} onKeyDown={onKeyDown} />
      <Signature text={account?.signature} />
      <div className="composer-actions">
        {onSuggest && !suggestions && (
          <button type="button" className="text-btn composer-suggest" disabled={suggesting} onClick={() => void suggest()}>
            {suggesting ? "Suggesting…" : "Suggest replies"}
          </button>
        )}
        <button type="button" className="text-btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary-btn compact" disabled={!canSend}>Send <Kbd>{SEND_KEYS}</Kbd></button>
      </div>
    </form>
  );
}
