import { useEffect, useMemo, useRef, useState } from "react";
import { changeArchived, changeRead, loadBody } from "./client.ts";
import type { Inboxes } from "./useInboxes.ts";
import { requestCheck } from "../extension/messages.ts";
import { snoozeUntil } from "../shared/model.ts";
import { addSnooze, removeSnooze, writeBodies } from "../shared/store.ts";
import type { Bodies } from "../shared/store.ts";
import { snoozeTime } from "../shared/time.ts";
import type { Message, Paragraph, SnoozeOptionId, Toast } from "../shared/types.ts";

type Kind = "read" | "archived" | "snoozed";

interface Target {
  id: string;
  accountId: string;
}

interface HistoryEntry extends Toast {
  kind: Kind;
  targets: Target[];
}

const REVERT: Record<Kind, (target: Target) => Promise<unknown>> = {
  read: (t) => changeRead(t.id, false, t.accountId),
  archived: (t) => changeArchived(t.id, false, t.accountId),
  snoozed: (t) => removeSnooze(t.id),
};

const plural = (count: number, done: string): string => (count > 1 ? `${count} messages ${done.toLowerCase()}` : done);
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

let toastKey = 0;

/**
 * Mark read, archive and snooze with optimistic hiding and one-step undo. Mail leaves the list at once and
 * comes back if Gmail refuses the change.
 */
export function useMailActions(inboxes: Inboxes, onError: (message: string) => void, initialBodies: Bodies) {
  const [hidden, setHidden] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [bodies, setBodies] = useState(initialBodies);
  const savedBodies = useRef(initialBodies);
  const history = useRef<HistoryEntry[]>([]);
  const requests = useRef(new Map<string, Promise<Paragraph[]>>());
  const live = useRef({ inboxes, onError });
  live.current = { inboxes, onError };

  // Once Gmail no longer lists a cleared message, it no longer needs hiding.
  useEffect(() => {
    setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([id, accountId]) => inboxes[accountId]?.messages.some((m) => m.id === id))));
  }, [inboxes]);

  const actions = useMemo(() => {
    function find(id: string): Message | undefined {
      return Object.values(live.current.inboxes).flatMap((inbox) => inbox?.messages ?? []).find((m) => m.id === id);
    }

    async function apply(ids: string[], kind: Kind, label: string, change: (message: Message) => Promise<unknown>) {
      const messages = ids.map(find).filter((m): m is Message => Boolean(m));
      const targets = messages.map((m) => ({ id: m.id, accountId: m.accountId }));
      setHidden((prev) => ({ ...prev, ...Object.fromEntries(targets.map((t) => [t.id, t.accountId])) }));
      const entry: HistoryEntry = { key: ++toastKey, label, kind, targets };
      history.current = [...history.current, entry];
      setToast(entry);
      try {
        await Promise.all(messages.map(change));
        requestCheck();
      } catch (error) {
        setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
        history.current = history.current.filter((h) => h !== entry);
        setToast(null);
        live.current.onError(errorMessage(error));
      }
    }

    /** Keeps the body for the next time the popup opens, alongside bodies of mail that is still listed. */
    function saveBody(id: string, paragraphs: Paragraph[]) {
      const listed = new Set(Object.values(live.current.inboxes).flatMap((inbox) => inbox?.messages.map((m) => m.id) ?? []));
      const kept = Object.entries(savedBodies.current).filter(([key]) => listed.has(key));
      savedBodies.current = { ...Object.fromEntries(kept), [id]: paragraphs };
      setBodies(savedBodies.current);
      writeBodies(savedBodies.current).catch((error: unknown) => console.warn("Letterglance could not keep a message body", error));
    }

    return {
      markRead: (ids: string[]) => apply(ids, "read", plural(ids.length, "Marked as read"), (m) => changeRead(m.id, true, m.accountId)),
      archive: (ids: string[]) => apply(ids, "archived", plural(ids.length, "Archived"), (m) => changeArchived(m.id, true, m.accountId)),
      snooze(ids: string[], optionId: SnoozeOptionId) {
        const until = snoozeUntil(optionId);
        return apply(ids, "snoozed", `Snoozed until ${snoozeTime(until)}`, (m) => addSnooze(m, until));
      },
      async undo() {
        const last = history.current.at(-1);
        if (!last) return;
        history.current = history.current.slice(0, -1);
        setToast(null);
        try {
          await Promise.all(last.targets.map(REVERT[last.kind]));
          setHidden((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !last.targets.some((t) => t.id === id))));
          requestCheck();
        } catch (error) {
          live.current.onError(errorMessage(error));
        }
      },
      notify: (label: string) => setToast({ key: ++toastKey, label, info: true }),
      dismissToast: () => setToast(null),
      loadBody(message: Message): Promise<Paragraph[]> {
        const saved = savedBodies.current[message.id];
        if (saved) return Promise.resolve(saved);
        let request = requests.current.get(message.id);
        if (!request) {
          request = loadBody(message.id, message.accountId).then((paragraphs) => {
            saveBody(message.id, paragraphs);
            return paragraphs;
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

  return { hidden, toast, bodies, actions };
}
