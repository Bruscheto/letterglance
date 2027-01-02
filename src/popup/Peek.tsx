import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Archive, ArrowBendUpLeft, ArrowLeft, ArrowSquareOut, CaretDown, CaretUp, Check, Clock, ImageSquare, Star, Trash } from "@phosphor-icons/react";
import { MailText } from "./MailText.tsx";
import { Attachments, Composer } from "./PeekParts.tsx";
import { Unsubscribe } from "./Unsubscribe.tsx";
import { IconButton, Kbd, SnoozeMenu, Swatch } from "./ui.tsx";
import { QUICK_MS, useQuickChange, useShortcuts } from "./hooks.ts";
import type { PeekPosition, RowAction } from "./useInboxNavigation.ts";
import { paragraphText } from "../shared/paragraphs.ts";
import { gmailUrl } from "../shared/model.ts";
import { isMarketing } from "../shared/unsubscribe.ts";
import { fullTime, shortTime } from "../shared/time.ts";
import type { AccountView, Attachment, Capabilities, Message, MessageBody, Paragraph as ParagraphData, PictureAttachment, ReplyTarget } from "../shared/types.ts";
import type { Assist, SummaryEntry } from "../ai/useAssist.ts";
import { tRich, useI18n } from "../i18n/react.tsx";

const LEAVE_MS = 160;

/** Many notifications open with their subject, which is already the title here. */
function withoutSubject(paragraphs: ParagraphData[], subject: string): ParagraphData[] {
  const repeats = paragraphs.length > 1 && paragraphText(paragraphs[0]).trim().toLowerCase() === subject.trim().toLowerCase();
  return repeats ? paragraphs.slice(1) : paragraphs;
}

type Body =
  | { state: "loading"; attachments: Attachment[] }
  | { state: "ready"; paragraphs: ParagraphData[]; attachments: Attachment[]; truncated?: boolean; pictured?: ParagraphData[] }
  /** Only Gmail's preview snippet is available (no loader, or loading failed). */
  | { state: "preview"; paragraphs: ParagraphData[]; attachments: Attachment[] };

type BodyLoader = (message: Message) => Promise<MessageBody>;

function useBody(message: Message, loadBody: BodyLoader | undefined): Body {
  const [loaded, setLoaded] = useState<{ id: string; body: MessageBody | null } | null>(null);
  const { id, body: inlineBody } = message;
  const request = useEffectEvent((loader: BodyLoader) => loader(message));
  useEffect(() => {
    if (inlineBody || !loadBody) return undefined;
    let active = true;
    request(loadBody)
      .then((body) => active && setLoaded({ id, body }))
      .catch(() => active && setLoaded({ id, body: null }));
    return () => {
      active = false;
    };
  }, [id, inlineBody, loadBody]);

  const attachments = message.attachments ?? [];
  if (message.body) return { state: "ready", paragraphs: message.body, attachments, truncated: message.bodyTruncated, pictured: message.pictured };
  if (!loadBody) return { state: "preview", paragraphs: [message.snippet], attachments };
  if (loaded?.id !== message.id) return { state: "loading", attachments };
  return loaded.body
    ? { state: "ready", ...loaded.body }
    : { state: "preview", paragraphs: [message.snippet], attachments };
}

/** Loads the messages either side in the background, so J and K land on a body that is already there. */
function usePrefetch(current: Message, neighbors: Message[], loadBody: BodyLoader | undefined) {
  const prefetch = useEffectEvent((id: string, load: BodyLoader) => {
    // A failed prefetch is retried, and reported, when the message is opened.
    neighbors.filter((m) => m.id !== id && !m.body).forEach((m) => load(m).catch(() => {}));
  });
  useEffect(() => {
    if (loadBody) prefetch(current.id, loadBody);
  }, [current.id, loadBody]);
}

function Summary({ entry }: { entry: SummaryEntry }) {
  const { t } = useI18n();
  return (
    <div className="peek-summary" aria-busy={entry.state === "loading"}>
      <p className="peek-summary-label">{t("peek.summary")}</p>
      <p className="peek-summary-text">{entry.state === "loading" ? t("assist.progress.summary") : entry.text}</p>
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
  loadPicture?: (message: Message, picture: PictureAttachment) => Promise<string>;
  /** Pictures on senders' sites load without asking. */
  alwaysPictures: boolean;
  assist: Assist;
  onBack: () => void;
  onAct: (kind: RowAction, until?: number) => void;
  onStep: (delta: number) => void;
  onSnoozeMenu: (open: boolean) => void;
  onToggleStar: () => void;
  /** The sender was already asked to stop. */
  unsubscribed: boolean;
  onUnsubscribe: () => Promise<void>;
  onReplyOpen: (open: boolean) => void;
  onDraft: (text: string) => void;
  onSend: (text: string, target: ReplyTarget) => void;
  /** The account's own addresses, which a reply to all leaves out. */
  own: string[];
  replyAll: boolean;
  onReplyAll: (all: boolean) => void;
}

export function Peek({ message, neighbors, account, isUnread, position, capabilities, snoozeOpen, replyOpen, draft, loadBody, loadPicture, alwaysPictures, assist,
  onBack, onAct, onStep, onSnoozeMenu, onToggleStar, unsubscribed, onUnsubscribe, onReplyOpen, onDraft, onSend, own, replyAll, onReplyAll }: PeekProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [sender, setSender]=useState<string|null>(null);
  const [leaving, setLeaving] = useState(false);
  const quick = useQuickChange(message.id);
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, [message.id]);
  const body = useBody(message, loadBody);
  usePrefetch(message, neighbors, loadBody);
  const [picturesFor, setPicturesFor] = useState<string | null>(null);
  const pictured = body.state === "ready" ? body.pictured : undefined;
  const showsPictures = alwaysPictures || picturesFor === message.id;
  const href = gmailUrl(account, message);
  const marketing = isMarketing(message);
  const starLabel = t(message.starred ? "action.removeStar" : "action.star");
  const summary = assist.summary(message.id);
  const canAssist = assist.enabled && body.state !== "loading";
  const summarize = () => canAssist && assist.summarize(message, body.paragraphs);
  const suggest = canAssist ? () => assist.suggestReplies(message, body.paragraphs) : undefined;
  useShortcuts({ "shift+s": summarize }, assist.enabled);

  function act(kind: RowAction, until?: number) {
    if (leaving) return;
    // Clicking through several messages, the text would fade out and back each time.
    const isQuick = performance.now() - shownAt.current < QUICK_MS;
    if (isQuick || matchMedia("(prefers-reduced-motion: reduce)").matches) return onAct(kind, until);
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      onAct(kind, until);
    }, LEAVE_MS);
  }

  return (
    <div className={"peek" + (leaving ? " is-leaving" : "")}>
      <div className="bar">
        <IconButton label={t("common.backToInbox")} shortcut="Esc" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <span className="bar-pos">{t("peek.position", { index: position.index + 1, count: position.count })}</span>
        <IconButton label={t("peek.newer")} shortcut="K" disabled={!position.hasPrev} onClick={() => onStep(-1)}><CaretUp size={14} /></IconButton>
        <IconButton label={t("peek.older")} shortcut="J" disabled={!position.hasNext} onClick={() => onStep(1)}><CaretDown size={14} /></IconButton>
        <span className="spacer" />
        {capabilities.archive && isUnread && (
          <IconButton label={t("action.archive")} shortcut="E" onClick={() => act("archive")}><Archive size={16} /></IconButton>
        )}
        <IconButton label={t("action.trash")} shortcut="#" onClick={() => act("trash")}><Trash size={16} /></IconButton>
        {capabilities.snooze && isUnread && (
          <span className="menu-anchor">
            <IconButton label={t("action.snooze")} shortcut="S" aria-expanded={snoozeOpen} onClick={() => onSnoozeMenu(!snoozeOpen)}><Clock size={16} /></IconButton>
            {snoozeOpen && <SnoozeMenu onClose={() => onSnoozeMenu(false)} onPick={(until) => act("snooze", until)} />}
          </span>
        )}
        <IconButton label={starLabel} shortcut="*" aria-pressed={Boolean(message.starred)} className={message.starred ? "is-starred" : ""} onClick={onToggleStar}>
          <Star size={16} weight={message.starred ? "fill" : "regular"} />
        </IconButton>
        <a className="icon-btn" href={href} target="_blank" rel="noreferrer" aria-label={t("shortcuts.gmail")}
          title={t("common.withShortcut", { label: t("shortcuts.gmail"), shortcut: "G" })}>
          <ArrowSquareOut size={16} />
        </a>
      </div>

      <article key={message.id} className={quick ? "peek-body is-quick" : "peek-body"}>
        <h2 className="peek-subject">{message.subject}</h2>
        <div className="peek-sender">
          <div className="author-row">
          <button type="button" className="author-line" aria-expanded={sender===message.id}
            aria-label={t("sky.from")+" "+message.from.name} onClick={()=>setSender(sender===message.id?null:message.id)}>
            {account && <Swatch color={account.color}/>}
            <span className="peek-name">{message.from.name}</span>
            <CaretDown size={12}/>
            <time title={fullTime(i18n,message.receivedAt)} dateTime={new Date(message.receivedAt).toISOString()}>{shortTime(i18n,message.receivedAt)}</time>
          </button>
          {marketing && <Unsubscribe message={message} account={account} sent={unsubscribed} onConfirm={onUnsubscribe} />}
          </div>
          {sender===message.id && <div className="author-details">
            <span>{message.from.email}</span>
            {account && <span>{tRich(i18n,"peek.to",{account:account.email})}</span>}
            <span>{fullTime(i18n,message.receivedAt)}</span>
            {message.unsubscribe && !marketing && <a className="peek-unsub" href={message.unsubscribe} title={message.unsubscribe.replace(/^mailto:/, "")} target="_blank" rel="noopener noreferrer">{t("peek.unsubscribe")}</a>}
          </div>}
        </div>
        {summary && <Summary entry={summary} />}
        {pictured && !showsPictures && (
          <div className="peek-pictures">
            <button type="button" className="secondary-btn" onClick={() => setPicturesFor(message.id)}><ImageSquare size={15} /> {t("peek.showPictures")}</button>
            <span>{t("peek.picturesNote")}</span>
          </div>
        )}
        <div className="peek-text" aria-busy={body.state === "loading"}>
          {body.state === "loading" ? (
            <div className="peek-loading" aria-label={t("peek.loading")}>
              <span className="sk" style={{ width: "92%" }} />
              <span className="sk" style={{ width: "84%" }} />
              <span className="sk" style={{ width: "60%" }} />
            </div>
          ) : (
            <MailText key={String(showsPictures)} paragraphs={withoutSubject((showsPictures && pictured) || body.paragraphs, message.subject)}
              load={loadPicture && ((picture) => loadPicture(message, picture))} />
          )}
          {body.state === "ready" && body.truncated && (
            <p className="peek-more">
              {tRich(i18n, "peek.truncated", { link: <a href={href} target="_blank" rel="noreferrer">{t("peek.readInGmail")}</a> })}
            </p>
          )}
          {body.state === "preview" && loadBody && (
            <p className="peek-more">
              {tRich(i18n, "peek.previewOnly", { link: <a href={href} target="_blank" rel="noreferrer">{t("peek.readInGmail")}</a> })}
            </p>
          )}
        </div>
        <Attachments attachments={body.attachments} href={href} />
      </article>

      {replyOpen ? (
        <Composer key={message.id} message={message} account={account} onSuggest={suggest} draft={draft} onDraft={onDraft} onSend={onSend}
          own={own} all={replyAll} onAll={onReplyAll} onCancel={() => onReplyOpen(false)} />
      ) : (
        <div className="peek-actions">
          {isUnread ? (
            <button type="button" className="primary-btn" onClick={() => act("read")}>
              <Check size={15} /> {t("action.markRead")} <Kbd>R</Kbd>
            </button>
          ) : position.hasNext ? (
            <button type="button" className="primary-btn" onClick={() => onStep(1)}>{t("peek.next")} <Kbd>J</Kbd></button>
          ) : (
            <p className="peek-note"><Check size={14} /> {t("peek.read")}</p>
          )}
          {assist.enabled && !summary && (
            <button type="button" className="secondary-btn" disabled={!canAssist} onClick={summarize}
              title={t("common.withShortcut", { label: t("peek.summarize"), shortcut: "Shift+S" })}>{t("peek.summarize")}</button>
          )}
          <button type="button" className="secondary-btn" onClick={() => onReplyOpen(true)}
            title={t("common.withShortcut", { label: t("shortcuts.reply"), shortcut: "Shift+R" })}>
            <ArrowBendUpLeft size={16}/> {t(draft ? "peek.continueReply" : "shortcuts.reply")}
          </button>
        </div>
      )}
    </div>
  );
}
