import { useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { Paperclip } from "@phosphor-icons/react";
import { Kbd, Segmented } from "./ui.tsx";
import { fileSize } from "../shared/model.ts";
import { everyone, hasOthers, replyTarget } from "../shared/recipients.ts";
import { withSignature } from "../shared/signature.ts";
import type { AccountView, Attachment, Message, ReplyTarget, Sender } from "../shared/types.ts";
import { isComposing } from "./hooks.ts";
import { tRich, useI18n } from "../i18n/react.tsx";

/** Attachment names and sizes; each opens the message in Gmail, where it can be previewed or downloaded. */
export function Attachments({ attachments, href }: { attachments: Attachment[]; href: string }) {
  const { t } = useI18n();
  if (!attachments.length) return null;
  return (
    <ul className="attachments" aria-label={t("peek.attachments")}>
      {attachments.map((attachment, i) => (
        <li key={i}>
          <a className="attachment" href={href} target="_blank" rel="noreferrer" title={t("peek.openAttachment", { name: attachment.name })}>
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
  onSend: (text: string, target: ReplyTarget) => void;
  /** The account's own addresses, which a reply to all leaves out. */
  own: string[];
  all: boolean;
  onAll: (all: boolean) => void;
  onCancel: () => void;
  /** Asks Assist for short replies; absent while Assist is off. */
  onSuggest?: () => Promise<string[] | null>;
}

/** The account's Gmail signature, read-only under the reply box, exactly as it will end the reply. */
function Signature({ text }: { text: string | undefined }) {
  const { t } = useI18n();
  if (!text?.trim()) return null;
  return (
    <div className="composer-signature" role="note" aria-label={t("composer.signature")} title={t("composer.signatureHint")}>
      {withSignature("", text).trimStart()}
    </div>
  );
}

/** Every recipient by name, each with its address on hover. */
function People({ people }: { people: Sender[] }) {
  const { locale } = useI18n();
  let next = 0;
  return new Intl.ListFormat(locale).formatToParts(people.map((p) => p.name)).map((part, i) => {
    if (part.type === "literal") return part.value;
    const person = people[next++];
    return <span key={i} className="composer-person" title={person.email}>{person.name}</span>;
  });
}

/** A plain-text reply in the same thread. Esc closes it and keeps the draft; Cmd/Ctrl+Enter sends. */
export function Composer({ message, account, draft, onDraft, onSend, own, all, onAll, onCancel, onSuggest }: ComposerProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const canSend = draft.trim().length > 0;
  const addresses = account ? [...own, account.email] : own;
  const choice = hasOthers(message, addresses);
  const target = replyTarget(message, addresses, all && choice);
  const people = everyone(target);
  const allCount = choice ? everyone(replyTarget(message, addresses, true)).length : 0;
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
    if (canSend) onSend(draft, target);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (isComposing(event)) return;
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
      {choice && (
        // After a click the user goes on typing; arrow keys stay in the choice.
        <div className="composer-choice" onClick={(event) => event.detail > 0 && textRef.current?.focus()}>
          <Segmented label={t("composer.recipients")} value={target.all ? "all" : "sender"} onChange={(value) => onAll(value === "all")}
            options={[{ value: "sender", label: t("composer.senderOnly") }, { value: "all", label: t("composer.replyAll", { count: allCount }) }]} />
        </div>
      )}
      <p className="composer-to">
        {tRich(i18n, "composer.to", { name: <span className="composer-name"><People people={people} /></span> })}
        {account?.email && <span className="composer-from" title={account.email}>{t("composer.from", { email: account.email })}</span>}
      </p>
      {suggestions && (
        <div className="suggestions" role="group" aria-label={t("composer.suggested")}>
          {suggestions.map((text) => (
            <button key={text} type="button" className="suggestion" onClick={() => pick(text)}>{text}</button>
          ))}
        </div>
      )}
      <textarea ref={textRef} className="composer-text" autoFocus rows={choice ? 3 : 4} value={draft} placeholder={t("composer.placeholder")}
        aria-label={target.all ? t("composer.replyToAll", { count: people.length }) : t("composer.replyTo", { name: target.to[0].name })} onChange={(e) => onDraft(e.target.value)} onKeyDown={onKeyDown} />
      <Signature text={account?.signature} />
      <div className="composer-actions">
        {onSuggest && !suggestions && (
          <button type="button" className="text-btn composer-suggest" disabled={suggesting} onClick={() => void suggest()}>
            {t(suggesting ? "composer.suggesting" : "composer.suggest")}
          </button>
        )}
        <button type="button" className="text-btn" onClick={onCancel}>{t("common.cancel")}</button>
        <button type="submit" className="primary-btn compact" disabled={!canSend}>{target.all ? t("composer.sendAll", { count: people.length }) : t("composer.send")} <Kbd>{SEND_KEYS}</Kbd></button>
      </div>
    </form>
  );
}
