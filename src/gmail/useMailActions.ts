import { useEffect, useMemo, useRef, useState } from "react";
import { changeArchived, changeRead, changeStarred, createReplyDraft, deleteDraft, loadBody, readDraftText, sendReply } from "./client.ts";
import type { Inboxes } from "./useInboxes.ts";
import { requestCheck } from "../extension/messages.ts";
import { REPLY_CANCELLED } from "../shared/model.ts";
import { OUTBOX_WAKE, REPLY_FAILED, REPLY_SENT, addPending, listPending, takePending } from "../shared/outbox.ts";
import type { PendingSend } from "../shared/outbox.ts";
import { addSnooze, removeSnooze, writeBodies } from "../shared/store.ts";
import type { Bodies } from "../shared/store.ts";
import { snoozeTime } from "../shared/time.ts";
import { withSignature } from "../shared/signature.ts";
import type { Message, MessageBody, RestoredReply, Toast } from "../shared/types.ts";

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
  snoozed: (t) => removeSnooze(t.id),
  starred: (t) => changeStarred(t.id, false, t.accountId),
  unstarred: (t) => changeStarred(t.id, true, t.accountId),
};

const HIDES = new Set<Kind>(["read", "archived", "snoozed"]);

const plural = (count: number, done: string): string => (count > 1 ? `${count} messages ${done.toLowerCase()}` : done);
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong. Please try again.");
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
export function useMailActions(inboxes: Inboxes, others: Message[], onError: (message: string) => void, initialBodies: Bodies) {
  const [hidden, setHidden] = useState<Record<string, string>>({});
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [restored, setRestored] = useState<RestoredReply | null>(null);
  const [bodies, setBodies] = useState(initialBodies);
  const savedBodies = useRef(initialBodies);
  const history = useRef<HistoryEntry[]>([]);
  const requests = useRef(new Map<string, Promise<MessageBody>>());
  const live = useRef({ inboxes, others, onError });
  live.current = { inboxes, others, onError };
  const waiters = useRef(new Map<string, Waiter>());

  // Once Gmail no longer lists a cleared message, it no longer needs hiding.
  useEffect(() => {
    setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([id, accountId]) => inboxes[accountId]?.messages.some((m) => m.id === id))));
  }, [inboxes]);

  const actions = useMemo(() => {
    function find(id: string): Message | undefined {
      const inbox = Object.values(live.current.inboxes).flatMap((snapshot) => snapshot?.messages ?? []);
      return [...inbox, ...live.current.others].find((m) => m.id === id);
    }

    /** Shows the change at once: hidden mail leaves the list, starred mail changes its star. */
    function show(kind: ChangeKind, targets: Target[]) {
      if (HIDES.has(kind)) setHidden((prev) => ({ ...prev, ...Object.fromEntries(targets.map((t) => [t.id, t.accountId])) }));
      else setStars((prev) => ({ ...prev, ...Object.fromEntries(targets.map((t) => [t.id, kind === "starred"])) }));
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
        live.current.onError(errorMessage(error));
      }
    }

    /**
     * Shows "Sending reply…" with Undo for a reply in the outbox and listens for the worker's report. Undo takes the
     * reply out of the outbox first; if the worker already took it, it is too late and the footer says so.
     */
    function watch(pending: Pick<PendingSend, "draftId" | "accountId">, holdMs: number, onSent: () => void,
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
          setToast({ key: ++toastKey, label: "Too late to undo. The reply was sent.", info: true });
        }).catch((error: unknown) => live.current.onError(errorMessage(error)));
      };
      const entry: HistoryEntry = { key: ++toastKey, label: "Sending reply…", kind: "reply", targets: [], cancel, holdMs: holdMs + SENT_GRACE_MS };
      waiters.current.set(pending.draftId, {
        entry,
        sent() {
          settle();
          setToast((current) => (current === entry || !current ? { key: ++toastKey, label: "Reply sent", info: true } : current));
          onSent();
        },
        failed() {
          settle();
          setToast((current) => (current === entry ? null : current));
          const error = new Error("Your reply wasn't sent. It's in Drafts in Gmail.");
          live.current.onError(error.message);
          onFailed(error);
        },
      });
      push(entry);
    }

    /** Keeps the body for the next time the popup opens, alongside bodies of mail still listed (inbox, Starred, search). */
    function saveBody(id: string, body: MessageBody) {
      const inbox = Object.values(live.current.inboxes).flatMap((snapshot) => snapshot?.messages.map((m) => m.id) ?? []);
      const listed = new Set([...inbox, ...live.current.others.map((m) => m.id)]);
      const kept = Object.entries(savedBodies.current).filter(([key]) => listed.has(key));
      savedBodies.current = { ...Object.fromEntries(kept), [id]: body };
      setBodies(savedBodies.current);
      writeBodies(savedBodies.current).catch((error: unknown) => console.warn("Letterglance could not keep a message body", error));
    }

    return {
      markRead: (ids: string[]) => apply(ids, "read", plural(ids.length, "Marked as read"), (m) => changeRead(m.id, true, m.accountId)),
      archive: (ids: string[]) => apply(ids, "archived", plural(ids.length, "Archived"), (m) => changeArchived(m.id, true, m.accountId)),
      snooze: (ids: string[], until: number) => apply(ids, "snoozed", `Snoozed until ${snoozeTime(until)}`, (m) => addSnooze(m, until)),
      setStarred: (ids: string[], starred: boolean) => apply(ids, starred ? "starred" : "unstarred",
        plural(ids.length, starred ? "Starred" : "Star removed"), (m) => changeStarred(m.id, starred, m.accountId)),
      /**
       * With a window, the reply waits as a Gmail draft that the worker sends when the window ends, so closing the
       * popup never loses it. Undo deletes the draft. Without one, it is sent at once.
       */
      async reply(message: Message, text: string, from: string, signature: string, delaySeconds: number): Promise<void> {
        if (!delaySeconds) {
          try {
            await sendReply(message, text, from, signature);
          } catch (error) {
            live.current.onError(errorMessage(error));
            throw error;
          }
          setToast({ key: ++toastKey, label: "Reply sent", info: true });
          return;
        }
        let draftId: string;
        try {
          draftId = await createReplyDraft(message, text, from, signature);
          const signatureChars = withSignature(text, signature).length - text.trimEnd().length;
          await addPending({ draftId, accountId: message.accountId, threadId: message.threadId, to: message.from.name, messageId: message.id,
            signatureChars: signature.trim() ? signatureChars : 0, dueAt: Date.now() + delaySeconds * SECOND });
        } catch (error) {
          live.current.onError(errorMessage(error));
          throw error;
        }
        wakeOutbox();
        return new Promise((resolve, reject) => {
          const pending = { draftId, accountId: message.accountId };
          watch(pending, delaySeconds * SECOND, resolve, (error) => reject(error), () => {
            deleteDraft(draftId, message.accountId).catch((error: unknown) => live.current.onError(errorMessage(error)));
            reject(new Error(REPLY_CANCELLED));
          });
        });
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
          await last.revert?.().catch((error: unknown) => live.current.onError(errorMessage(error)));
          return;
        }
        try {
          await Promise.all(last.targets.map(REVERT[last.kind]));
          unshow(last.kind, last.targets.map((t) => t.id));
          requestCheck();
        } catch (error) {
          live.current.onError(errorMessage(error));
        }
      },
      /**
       * A reply sent before the popup last closed. Undo reads its text back from the draft, deletes the draft and puts
       * the text in the reply box again; if Gmail can't give the text back, the reply stays in Drafts.
       */
      resume(pending: PendingSend) {
        watch(pending, Math.max(0, pending.dueAt - Date.now()), () => {}, () => {}, () => {
          const { messageId } = pending;
          const restore = async () => {
            if (!messageId) throw new Error("No message to restore to");
            const text = await readDraftText(pending.draftId, pending.accountId, pending.signatureChars);
            await deleteDraft(pending.draftId, pending.accountId);
            setRestored({ key: ++toastKey, messageId, text });
            setToast({ key: ++toastKey, label: "Not sent. Your reply is back in its reply box.", info: true });
          };
          restore().catch(() => setToast({ key: ++toastKey, label: "Not sent. The reply is in Drafts in Gmail.", info: true }));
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
          request = loadBody(message.id, message.accountId).then((body) => {
            saveBody(message.id, body);
            return body;
          }, (error: unknown) => {
            requests.current.delete(message.id);
            throw error;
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
