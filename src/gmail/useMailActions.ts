import { useEffect, useMemo, useRef, useState } from "react";
import { gmailId, knownKey, messageKey } from "../shared/messageKey.ts";
import { changeArchived, changeRead, changeStarred, createReplyDraft, deleteDraft, loadBody, readDraftText, sendReply, sendUnsubscribe } from "./client.ts";
import type { Inboxes } from "./useInboxes.ts";
import { requestCheck } from "../extension/messages.ts";
import { LocalizedError, ReplyCancelledError } from "../shared/errors.ts";
import type { I18n } from "../i18n/index.ts";
import { OUTBOX_WAKE, REPLY_FAILED, REPLY_SENT, addPending, listPending, takePending } from "../shared/outbox.ts";
import type { PendingSend } from "../shared/outbox.ts";
import { addSnooze, connectedAccounts, removeSnooze, writeBodies } from "../shared/store.ts";
import type { Bodies } from "../shared/store.ts";
import { everyone } from "../shared/recipients.ts";
import { snoozeTime } from "../shared/time.ts";
import { withSignature } from "../shared/signature.ts";
import type { Message, MessageBody, ReplyTarget, RestoredReply, Toast } from "../shared/types.ts";

type Kind = "read" | "archived" | "snoozed" | "starred" | "unstarred" | "reply" | "other";
type ChangeKind = Exclude<Kind, "reply" | "other">;

interface Target {
  id: string;
  accountId: string;
}

interface HistoryEntry extends Toast {
  kind: Kind;
  targets: Target[];
  /** Stops a reply that is still waiting to be sent. */
  cancel?: () => void;
  /** Undoes a change that is not about messages (a sender choice). */
  revert?: () => Promise<unknown>;
}

const REVERT: Record<ChangeKind, (target: Target) => Promise<unknown>> = {
  read: (t) => changeRead(t.id, false, t.accountId),
  archived: (t) => changeArchived(t.id, false, t.accountId),
  snoozed: (t) => removeSnooze(messageKey(t)),
  starred: (t) => changeStarred(t.id, false, t.accountId),
  unstarred: (t) => changeStarred(t.id, true, t.accountId),
};

const HIDES = new Set<Kind>(["read", "archived", "snoozed"]);

const without = <T,>(record: Record<string, T>, ids: string[]): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([id]) => !ids.includes(id)));

let toastKey = 0;

/** The "Sending reply…" toast stays a little past the window, until the worker says the reply went. */
const SENT_GRACE_MS = 3000;
const SECOND = 1000;

/** A reply waiting in the worker's outbox, and what the popup does when the worker reports on it. */
interface Waiter {
  entry: HistoryEntry;
  sent: () => void;
  failed: () => void;
}

const wakeOutbox = (): void => {
  chrome.runtime.sendMessage({ type: OUTBOX_WAKE }).catch(() => {});
};

/**
 * Mark read, archive, snooze and star with optimistic updates and one-step undo. Mail leaves the list at once and
 * comes back if Gmail refuses the change. `others` holds mail loaded outside the inbox (Starred, search results).
 */
export function useMailActions(inboxes: Inboxes, others: Message[], onError: (error: unknown) => void, initialBodies: Bodies, i18n: I18n) {
  const [hidden, setHidden] = useState<Record<string, string>>({});
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [restored, setRestored] = useState<RestoredReply | null>(null);
  const [bodies, setBodies] = useState(initialBodies);
  const savedBodies = useRef(initialBodies);
  const history = useRef<HistoryEntry[]>([]);
  const requests = useRef(new Map<string, Promise<MessageBody>>());
  const live = useRef({ inboxes, others, onError, i18n });
  live.current = { inboxes, others, onError, i18n };
  const waiters = useRef(new Map<string, Waiter>());

  // Once Gmail no longer lists a cleared message, it no longer needs hiding.
  useEffect(() => {
    setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([id, accountId]) => inboxes[accountId]?.messages.some((m) => messageKey(m) === id))));
  }, [inboxes]);

  const actions = useMemo(() => {
    const t: I18n["t"] = (key, params) => live.current.i18n.t(key, params);

    function find(id: string): Message | undefined {
      const inbox = Object.values(live.current.inboxes).flatMap((snapshot) => snapshot?.messages ?? []);
      return [...inbox, ...live.current.others].find((m) => messageKey(m) === id);
    }

    /** Shows the change at once: hidden mail leaves the list, starred mail changes its star. */
    function show(kind: ChangeKind, targets: Target[]) {
      if (HIDES.has(kind)) setHidden((prev) => ({ ...prev, ...Object.fromEntries(targets.map((t) => [messageKey(t), t.accountId])) }));
      else setStars((prev) => ({ ...prev, ...Object.fromEntries(targets.map((t) => [messageKey(t), kind === "starred"])) }));
    }

    function unshow(kind: ChangeKind, ids: string[]) {
      if (HIDES.has(kind)) setHidden((prev) => without(prev, ids));
      else setStars((prev) => without(prev, ids));
    }

    function push(entry: HistoryEntry) {
      history.current = [...history.current, entry];
      setToast(entry);
    }

    function drop(entry: HistoryEntry) {
      history.current = history.current.filter((h) => h !== entry);
    }

    async function apply(ids: string[], kind: ChangeKind, label: string, change: (message: Message) => Promise<unknown>) {
      const messages = ids.map(find).filter((m): m is Message => Boolean(m));
      if (!messages.length) return;
      const targets = messages.map((m) => ({ id: m.id, accountId: m.accountId }));
      show(kind, targets);
      const entry: HistoryEntry = { key: ++toastKey, label, kind, targets };
      push(entry);
      try {
        await Promise.all(messages.map(change));
        requestCheck();
      } catch (error) {
        unshow(kind, ids);
        drop(entry);
        setToast(null);
        live.current.onError(error);
      }
    }

    /**
     * Shows "Sending reply…" with Undo for a reply in the outbox and listens for the worker's report. Undo takes the
     * reply out of the outbox first; if the worker already took it, it is too late and the footer says so.
     */
    function watch(pending: Pick<PendingSend, "draftId" | "accountId">, label: string, holdMs: number, onSent: () => void,
      onFailed: (error: Error) => void, onCancelled: () => void) {
      const settle = () => {
        waiters.current.delete(pending.draftId);
        drop(entry);
      };
      const cancel = () => {
        takePending(pending.draftId).then((taken) => {
          settle();
          if (taken) {
            onCancelled();
            return;
          }
          setToast({ key: ++toastKey, label: t("status.tooLateToUndo"), info: true });
        }).catch((error: unknown) => live.current.onError(error));
      };
      const entry: HistoryEntry = { key: ++toastKey, label, kind: "reply", targets: [], cancel, holdMs: holdMs + SENT_GRACE_MS };
      waiters.current.set(pending.draftId, {
        entry,
        sent() {
          settle();
          setToast((current) => (current === entry || !current ? { key: ++toastKey, label: t("status.replySent"), info: true } : current));
          onSent();
        },
        failed() {
          settle();
          setToast((current) => (current === entry ? null : current));
          const error = new LocalizedError("errors.replyNotSent");
          live.current.onError(error);
          onFailed(error);
        },
      });
      push(entry);
    }

    /** Keeps the body for the next time the popup opens, alongside bodies of mail still listed (inbox, Starred, search). */
    function saveBody(id: string, body: MessageBody) {
      const inbox = Object.values(live.current.inboxes).flatMap((snapshot) => snapshot?.messages.map(messageKey) ?? []);
      const listed = new Set([...inbox, ...live.current.others.map(messageKey)]);
      const kept = Object.entries(savedBodies.current).filter(([key]) => listed.has(key));
      savedBodies.current = { ...Object.fromEntries(kept), [id]: body };
      setBodies(savedBodies.current);
      writeConnectedBodies().catch((error: unknown) => console.warn("Letterglance could not keep a message body", error));
    }

    /** Another open popup page may have removed an account while this one waited for a body. */
    async function writeConnectedBodies() {
      const prefixes = (await connectedAccounts()).map((a) => knownKey(a.id, ""));
      const kept = Object.entries(savedBodies.current).filter(([key]) => prefixes.some((prefix) => key.startsWith(prefix)));
      await writeBodies(Object.fromEntries(kept));
    }

    async function forgetAccount(accountId: string) {
      const prefix = knownKey(accountId, "");
      for (const key of requests.current.keys()) {
        if (key.startsWith(prefix)) requests.current.delete(key);
      }
      const keep = <T,>(record: Record<string, T>) =>
        Object.fromEntries(Object.entries(record).filter(([key]) => !key.startsWith(prefix)));
      savedBodies.current = keep(savedBodies.current);
      setBodies(savedBodies.current);
      setStars(keep);
      setHidden(keep);
      history.current = history.current.filter((entry) => !entry.targets.some((target) => target.accountId === accountId));
      await writeBodies(savedBodies.current);
    }

    return {
      forgetAccount,
      markRead: (ids: string[]) => apply(ids, "read", t("status.markedRead", { count: ids.length }), (m) => changeRead(m.id, true, m.accountId)),
      archive: (ids: string[]) => apply(ids, "archived", t("status.archived", { count: ids.length }), (m) => changeArchived(m.id, true, m.accountId)),
      snooze: (ids: string[], until: number) => apply(ids, "snoozed", t("status.snoozedUntil", { time: snoozeTime(live.current.i18n, until) }),
        (m) => addSnooze(m, until)),
      setStarred: (ids: string[], starred: boolean) => apply(ids, starred ? "starred" : "unstarred",
        t(starred ? "status.starred" : "status.starRemoved", { count: ids.length }), (m) => changeStarred(m.id, starred, m.accountId)),
      /**
       * With a window, the reply waits as a Gmail draft that the worker sends when the window ends, so closing the
       * popup never loses it. Undo deletes the draft. Without one, it is sent at once.
       */
      async reply(message: Message, text: string, from: string, signature: string, delaySeconds: number, target: ReplyTarget): Promise<void> {
        if (!delaySeconds) {
          try {
            await sendReply(message, text, from, signature, target);
          } catch (error) {
            live.current.onError(error);
            throw error;
          }
          setToast({ key: ++toastKey, label: t("status.replySent"), info: true });
          return;
        }
        let draftId: string;
        try {
          draftId = await createReplyDraft(message, text, from, signature, target);
          const signatureChars = withSignature(text, signature).length - text.trimEnd().length;
          await addPending({ draftId, accountId: message.accountId, threadId: message.threadId, to: target.to[0].name, all: target.all, messageId: gmailId(message.id),
            signatureChars: signature.trim() ? signatureChars : 0, dueAt: Date.now() + delaySeconds * SECOND });
        } catch (error) {
          live.current.onError(error);
          throw error;
        }
        wakeOutbox();
        return new Promise((resolve, reject) => {
          const pending = { draftId, accountId: message.accountId };
          const label = target.all ? t("status.sendingReplyAll", { count: everyone(target).length }) : t("status.sendingReply");
          watch(pending, label, delaySeconds * SECOND, resolve, (error) => reject(error), () => {
            deleteDraft(draftId, message.accountId).catch((error: unknown) => live.current.onError(error));
            reject(new ReplyCancelledError());
          });
        });
      },
      async unsubscribe(message: Message, from: string): Promise<void> {
        if (!message.oneClick) return;
        await sendUnsubscribe(message.oneClick, from, message.accountId);
        setToast({ key: ++toastKey, label: t("status.unsubscribeSent"), info: true });
      },
      async undo() {
        const last = history.current.at(-1);
        if (!last) return;
        history.current = history.current.slice(0, -1);
        setToast(null);
        if (last.kind === "reply") {
          last.cancel?.();
          return;
        }
        if (last.kind === "other") {
          await last.revert?.().catch((error: unknown) => live.current.onError(error));
          return;
        }
        try {
          await Promise.all(last.targets.map(REVERT[last.kind]));
          unshow(last.kind, last.targets.map(messageKey));
          requestCheck();
        } catch (error) {
          live.current.onError(error);
        }
      },
      /**
       * A reply sent before the popup last closed. Undo reads its text back from the draft, deletes the draft and puts
       * the text in the reply box again; if Gmail can't give the text back, the reply stays in Drafts.
       */
      resume(pending: PendingSend) {
        watch(pending, t("status.sendingReply"), Math.max(0, pending.dueAt - Date.now()), () => {}, () => {}, () => {
          const { messageId } = pending;
          const restore = async () => {
            if (!messageId) throw new Error("No message to restore to");
            const text = await readDraftText(pending.draftId, pending.accountId, pending.signatureChars);
            await deleteDraft(pending.draftId, pending.accountId);
            setRestored({ key: ++toastKey, messageId: knownKey(pending.accountId, messageId), text, all: Boolean(pending.all) });
            setToast({ key: ++toastKey, label: t("status.replyRestored"), info: true });
          };
          restore().catch(() => setToast({ key: ++toastKey, label: t("status.replyInDrafts"), info: true }));
        });
      },
      notify: (label: string) => setToast({ key: ++toastKey, label, info: true }),
      /** Shows a confirmation whose Undo runs `revert`. */
      remember: (label: string, revert: () => Promise<unknown>) => push({ key: ++toastKey, label, kind: "other", targets: [], revert }),
      dismissToast: () => setToast(null),
      loadBody(message: Message): Promise<MessageBody> {
        const saved = savedBodies.current[message.id];
        if (saved) return Promise.resolve(saved);
        let request = requests.current.get(message.id);
        if (!request) {
          request = loadBody(gmailId(message.id), message.accountId).then((body) => {
            if (requests.current.get(message.id) === request) saveBody(message.id, body);
            return body;
          }).finally(() => {
            if (requests.current.get(message.id) === request) requests.current.delete(message.id);
          });
          requests.current.set(message.id, request);
        }
        return request;
      },
    };
  }, []);

  // The worker reports when a waiting reply went out or failed.
  useEffect(() => {
    const listener = (message: unknown) => {
      const { type, draftId } = (message ?? {}) as { type?: string; draftId?: string };
      const waiter = typeof draftId === "string" ? waiters.current.get(draftId) : undefined;
      if (type === REPLY_SENT) waiter?.sent();
      if (type === REPLY_FAILED) waiter?.failed();
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  // A reply sent before the popup last closed may still be waiting: offer its Undo again. Its text is no longer
  // here, so Undo leaves it in Gmail's Drafts instead of deleting it.
  useEffect(() => {
    listPending().then((pending) => {
      for (const entry of pending) {
        if (waiters.current.has(entry.draftId)) continue;
        actions.resume(entry);
      }
      if (pending.length) wakeOutbox();
    }).catch((error: unknown) => console.warn("Letterglance could not read waiting replies", error));
  }, [actions]);

  return { hidden, stars, toast, bodies, restored, actions };
}
