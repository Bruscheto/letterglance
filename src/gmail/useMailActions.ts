import { useEffect, useMemo, useRef, useState } from "react";
import { gmailId, knownKey, messageKey } from "../shared/messageKey.ts";
import { changeArchived, changeRead, changeStarred, createReplyDraft, deleteDraft, loadBody, loadPicture, moveToTrash, readDraftText, restoreFromTrash, sendReply, sendUnsubscribe } from "./client.ts";
import type { Inboxes } from "./useInboxes.ts";
import { requestCheck } from "../extension/messages.ts";
import { LocalizedError, ReplyCancelledError, describeError } from "../shared/errors.ts";
import type { I18n, MessageKey } from "../i18n/index.ts";
import { OUTBOX_WAKE, REPLY_FAILED, REPLY_READ, REPLY_SENT, addPending, forgetPending, listPending, takePending } from "../shared/outbox.ts";
import type { PendingSend } from "../shared/outbox.ts";
import { addSnooze, connectedAccounts, dropStarred, expireStarred, removeSnooze, writeBodies } from "../shared/store.ts";
import type { Bodies } from "../shared/store.ts";
import { everyone } from "../shared/recipients.ts";
import { snoozeTime } from "../shared/time.ts";
import { withSignature } from "../shared/signature.ts";
import type { ActionFailure, Message, MessageBody, PictureAttachment, ReplyTarget, RestoredReply, Toast } from "../shared/types.ts";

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

const FAILED = {
  read: "failed.read", archived: "failed.archived", snoozed: "failed.snoozed", starred: "failed.starred", unstarred: "failed.unstarred",
  trashed: "failed.trashed", undo: "failed.undo", reply: "failed.reply", sender: "failed.sender", notSpam: "failed.notSpam",
} as const satisfies Record<string, MessageKey>;

interface Failure {
  key: number;
  /** Absent when the error says it all. */
  what?: keyof typeof FAILED;
  error: unknown;
  /** The messages it is about: several failures of one kind are told, and tried again, as one. */
  targets: Target[];
  /** Keeps changes apart that can't be repeated as one, such as snoozes to different times. */
  group?: string;
  again?: (targets: Target[]) => void;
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

/** After a star changed in Gmail, the kept Starred list is out of date. */
const starsChanged = (kind: ChangeKind): void => {
  if (kind !== "starred" && kind !== "unstarred") return;
  expireStarred().catch((error: unknown) => console.warn("Letterglance could not refresh starred mail", error));
};

let toastKey = 0;

/** The "Sending reply…" toast stays a little past the window, until the worker says the reply went. */
const SENT_GRACE_MS = 3000;
const SECOND = 1000;

function describeFailure({ key, what, error, targets, again }: Failure, i18n: I18n, dismiss: () => void): ActionFailure {
  // "Gmail could not complete the request" adds nothing to what failed.
  const reason = what && error instanceof LocalizedError && error.key === "errors.gmailFailed" ? "" : describeError(error, i18n);
  const text = !what ? reason : reason ? i18n.t("failed.because", { what: i18n.t(FAILED[what], { count: targets.length }), reason })
    : i18n.t(FAILED[what], { count: targets.length });
  return {
    key, text, dismiss,
    retry: again && (() => {
      dismiss();
      again(targets);
    }),
  };
}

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
 * Mark read, archive, delete, snooze and star with optimistic updates and one-step undo. Mail leaves the list at once and
 * comes back if Gmail refuses the change, with a note that can try just that again. `others` holds mail loaded outside the inbox (Starred, search results).
 */
export function useMailActions(inboxes: Inboxes, others: Message[], initialBodies: Bodies, i18n: I18n) {
  const [hidden, setHidden] = useState<Record<string, string>>({});
  /** Deleted mail leaves every list, not only the inbox, and apart from `hidden` so Undo of a delete keeps what was read. */
  const [trashed, setTrashed] = useState<Record<string, string>>({});
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [restored, setRestored] = useState<RestoredReply | null>(null);
  const [bodies, setBodies] = useState(initialBodies);
  const savedBodies = useRef(initialBodies);
  const history = useRef<HistoryEntry[]>([]);
  const requests = useRef(new Map<string, Promise<MessageBody>>());
  const live = useRef({ inboxes, others, hidden, i18n });
  live.current = { inboxes, others, hidden, i18n };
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

    function fail(error: unknown, details: Omit<Failure, "key" | "error" | "targets"> & { targets?: Target[] } = {}) {
      const { targets = [], ...rest } = details;
      setFailure((prev) => {
        const together = prev && targets.length && prev.what === rest.what && prev.group === rest.group ? prev.targets : [];
        const added = targets.filter((target) => !together.some((other) => messageKey(other) === messageKey(target)));
        return { ...rest, key: ++toastKey, error, targets: [...together, ...added] };
      });
    }

    /** Messages the user acts on again are no longer part of an earlier failure. */
    function forgetFailed(keys: string[]) {
      setFailure((prev) => {
        if (!prev?.targets.length) return prev;
        const targets = prev.targets.filter((target) => !keys.includes(messageKey(target)));
        return targets.length ? { ...prev, targets } : null;
      });
    }

    /** After a partial failure the toast counts, and Undo covers, only what Gmail did. */
    function keepDone(entry: HistoryEntry, done: Target[], label: string) {
      entry.targets = done;
      if (!done.length) drop(entry);
      setToast((current) => (current !== entry ? current : done.length ? { ...entry, label } : null));
    }

    async function apply(ids: string[], kind: ChangeKind, label: (count: number) => string, change: (message: Message) => Promise<unknown>, group?: string) {
      const messages = ids.map(find).filter((m): m is Message => Boolean(m));
      if (!messages.length) return;
      const targets = messages.map((m) => ({ id: m.id, accountId: m.accountId }));
      forgetFailed(ids);
      show(kind, targets);
      const entry: HistoryEntry = { key: ++toastKey, label: label(targets.length), kind, targets };
      push(entry);
      const results = await Promise.allSettled(messages.map(change));
      const failed = targets.filter((_, i) => results[i].status === "rejected");
      const done = targets.filter((target) => !failed.includes(target));
      if (done.length) {
        requestCheck();
        starsChanged(kind);
      }
      const failure = results.find((r) => r.status === "rejected");
      if (!failure) return;
      // Undone meanwhile: nothing is missing.
      const wanted = history.current.includes(entry);
      unshow(kind, failed.map(messageKey));
      keepDone(entry, done, label(done.length));
      if (wanted) {
        fail(failure.reason, { what: kind, group, targets: failed, again: (list) => void apply(list.map(messageKey), kind, label, change, group) });
      }
    }

    /**
     * Moves mail to Gmail's Trash. Takes the messages themselves, because one opened from a search or already read may
     * no longer be listed. Mail Gmail refused to move comes back, and the rest stays undoable.
     */
    async function trash(messages: Target[]) {
      if (!messages.length) return;
      const targets = messages.map((m) => ({ id: gmailId(m.id), accountId: m.accountId }));
      forgetFailed(targets.map(messageKey));
      setTrashed((prev) => ({ ...prev, ...Object.fromEntries(targets.map((target) => [messageKey(target), target.accountId])) }));
      const bringBack = (list: Target[]) => setTrashed((prev) => without(prev, list.map(messageKey)));
      const moves = Promise.allSettled(targets.map(async (target) => {
        const key = messageKey(target);
        // Mail cleared here may have been archived, so only mail still showing in the inbox is sure to be in it.
        const listed = !live.current.hidden[key] && live.current.inboxes[target.accountId]?.messages.some((m) => m.id === target.id);
        const toInbox = await moveToTrash(target.id, target.accountId, listed || undefined);
        return { ...target, toInbox };
      }));
      /** What Undo still has to put back, so trying it again skips the rest. */
      let left: (Target & { toInbox: boolean })[] | undefined;
      const entry: HistoryEntry = {
        key: ++toastKey, label: t("status.trashed", { count: targets.length }), kind: "other", targets,
        // Undo waits for the move, or Gmail could get the two in the wrong order.
        async revert() {
          const moved = left ?? (await moves).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
          const results = await Promise.allSettled(moved.map((m) => restoreFromTrash(m.id, m.toInbox, m.accountId)));
          bringBack(moved.filter((_, i) => results[i].status === "fulfilled"));
          left = moved.filter((_, i) => results[i].status === "rejected");
          requestCheck();
          const failure = results.find((r) => r.status === "rejected");
          if (failure) throw failure.reason;
        },
      };
      push(entry);
      const results = await moves;
      const moved = targets.filter((_, i) => results[i].status === "fulfilled");
      const failure = results.find((r) => r.status === "rejected");
      if (failure) {
        const refused = targets.filter((target) => !moved.includes(target));
        const wanted = history.current.includes(entry);
        bringBack(refused);
        keepDone(entry, moved, t("status.trashed", { count: moved.length }));
        if (wanted) fail(failure.reason, { what: "trashed", targets: refused, again: (list) => void trash(list) });
      }
      if (!moved.length) return;
      requestCheck();
      // A snoozed message would otherwise come back with a reminder, and Starred would open with it still listed.
      await Promise.all([dropStarred(moved.map(messageKey)), ...moved.map((target) => removeSnooze(messageKey(target)))])
        .catch((error: unknown) => console.warn("Letterglance could not forget deleted mail", error));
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
            forgetPending(taken).catch((error: unknown) => console.warn("Letterglance could not forget an undone reply", error));
            onCancelled();
            return;
          }
          setToast({ key: ++toastKey, label: t("status.tooLateToUndo"), info: true });
        }).catch((error: unknown) => fail(error, { what: "undo" }));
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
          fail(error);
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
      setTrashed(keep);
      setFailure((prev) => (prev?.targets.some((target) => target.accountId === accountId) ? null : prev));
      history.current = history.current.filter((entry) => !entry.targets.some((target) => target.accountId === accountId));
      await writeBodies(savedBodies.current);
    }

    async function revert(entry: HistoryEntry) {
      const again = () => void revert(entry);
      if (entry.kind === "other" || entry.kind === "reply") {
        await entry.revert?.().catch((error: unknown) => fail(error, { what: "undo", again }));
        return;
      }
      const { kind, targets } = entry;
      const results = await Promise.allSettled(targets.map(REVERT[kind]));
      const left = targets.filter((_, i) => results[i].status === "rejected");
      unshow(kind, targets.filter((target) => !left.includes(target)).map(messageKey));
      if (left.length < targets.length) {
        requestCheck();
        starsChanged(kind);
      }
      const failure = results.find((r) => r.status === "rejected");
      if (!failure) return;
      entry.targets = left;
      fail(failure.reason, { what: "undo", again });
    }

    return {
      forgetAccount,
      fail,
      dismissFailure: () => setFailure(null),
      markRead: (ids: string[]) => apply(ids, "read", (count) => t("status.markedRead", { count }), (m) => changeRead(m.id, true, m.accountId)),
      archive: (ids: string[]) => apply(ids, "archived", (count) => t("status.archived", { count }), (m) => changeArchived(m.id, true, m.accountId)),
      trash,
      snooze: (ids: string[], until: number) => apply(ids, "snoozed", () => t("status.snoozedUntil", { time: snoozeTime(live.current.i18n, until) }),
        (m) => addSnooze(m, until), String(until)),
      setStarred: (ids: string[], starred: boolean) => apply(ids, starred ? "starred" : "unstarred",
        (count) => t(starred ? "status.starred" : "status.starRemoved", { count }), (m) => changeStarred(m.id, starred, m.accountId)),
      /**
       * With a window, the reply waits as a Gmail draft that the worker sends when the window ends, so closing the
       * popup never loses it. Undo deletes the draft. Without one, it is sent at once.
       */
      async reply(message: Message, text: string, from: string, signature: string, delaySeconds: number, target: ReplyTarget): Promise<void> {
        if (!delaySeconds) {
          try {
            await sendReply(message, text, from, signature, target);
          } catch (error) {
            fail(error, { what: "reply" });
            throw error;
          }
          // The message is answered. If Gmail refuses this, it only stays unread.
          const answered = { id: gmailId(message.id), accountId: message.accountId };
          changeRead(answered.id, true, answered.accountId).then(() => {
            show("read", [answered]);
            requestCheck();
          }).catch((error: unknown) => console.warn("Letterglance could not mark an answered message as read", error));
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
          fail(error, { what: "reply" });
          throw error;
        }
        wakeOutbox();
        return new Promise((resolve, reject) => {
          const pending = { draftId, accountId: message.accountId };
          const label = target.all ? t("status.sendingReplyAll", { count: everyone(target).length }) : t("status.sendingReply");
          watch(pending, label, delaySeconds * SECOND, resolve, (error) => reject(error), () => {
            deleteDraft(draftId, message.accountId).catch((error: unknown) => console.warn("Letterglance could not delete an undone draft", error));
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
        await revert(last);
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
      loadPicture: (message: Message, picture: PictureAttachment) => loadPicture(gmailId(message.id), message.accountId, picture),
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
      const { type, draftId, accountId, messageId } = (message ?? {}) as { type?: string; draftId?: string; accountId?: string; messageId?: string };
      const waiter = typeof draftId === "string" ? waiters.current.get(draftId) : undefined;
      if (type === REPLY_SENT) waiter?.sent();
      if (type === REPLY_FAILED) waiter?.failed();
      if (type === REPLY_READ && accountId && messageId) setHidden((prev) => ({ ...prev, [knownKey(accountId, gmailId(messageId))]: accountId }));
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

  return { hidden, trashed, stars, toast, failure: failure && describeFailure(failure, i18n, () => setFailure(null)), bodies, restored, actions };
}
