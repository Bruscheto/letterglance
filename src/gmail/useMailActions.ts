import { useEffect, useMemo, useRef, useState } from "react";
import { changeArchived, changeRead, changeStarred, loadBody, sendReply } from "./client.ts";
import type { Inboxes } from "./useInboxes.ts";
import { requestCheck } from "../extension/messages.ts";
import { REPLY_CANCELLED, SEND_DELAY_MS } from "../shared/model.ts";
import { addSnooze, removeSnooze, writeBodies } from "../shared/store.ts";
import type { Bodies } from "../shared/store.ts";
import { snoozeTime } from "../shared/time.ts";
import type { Message, MessageBody, Toast } from "../shared/types.ts";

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

/**
 * Mark read, archive, snooze and star with optimistic updates and one-step undo. Mail leaves the list at once and
 * comes back if Gmail refuses the change. `others` holds mail loaded outside the inbox (Starred, search results).
 */
export function useMailActions(inboxes: Inboxes, others: Message[], onError: (message: string) => void, initialBodies: Bodies) {
  const [hidden, setHidden] = useState<Record<string, string>>({});
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [bodies, setBodies] = useState(initialBodies);
  const savedBodies = useRef(initialBodies);
  const history = useRef<HistoryEntry[]>([]);
  const requests = useRef(new Map<string, Promise<MessageBody>>());
  const live = useRef({ inboxes, others, onError });
  live.current = { inboxes, others, onError };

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
      reply(message: Message, text: string, from: string): Promise<void> {
        return new Promise((resolve, reject) => {
          const cancel = () => {
            clearTimeout(timer);
            reject(new Error(REPLY_CANCELLED));
          };
          const entry: HistoryEntry = { key: ++toastKey, label: "Sending reply…", kind: "reply", targets: [], cancel };
          const timer = setTimeout(async () => {
            drop(entry);
            setToast((current) => (current === entry ? null : current));
            try {
              await sendReply(message, text, from);
              setToast({ key: ++toastKey, label: "Reply sent", info: true });
              resolve();
            } catch (error) {
              live.current.onError(errorMessage(error));
              reject(error);
            }
          }, SEND_DELAY_MS);
          push(entry);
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

  return { hidden, stars, toast, bodies, actions };
}
