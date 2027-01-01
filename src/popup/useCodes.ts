import { useEffect, useEffectEvent, useState } from "react";
import { codeIn, cueIn, textOf } from "../shared/cues.ts";
import type { Message, MessageBody, Paragraph } from "../shared/types.ts";

const plain = (paragraphs: Paragraph[]): string =>
  paragraphs.map((p) => (typeof p === "string" ? p : p.map((segment) => segment.text).join(""))).join("\n");

/**
 * Message id to the code its row can copy, for mail whose code still works. A message whose subject and preview
 * don't show the code has its text read, here in the open popup and never in the background.
 */
export function useCodes(messages: Message[], now: number, loadBody?: (message: Message) => Promise<MessageBody>): Record<string, string> {
  const [fromBody, setFromBody] = useState<Record<string, string | null>>({});
  const waiting = messages.filter((m) => cueIn(m, now) === "code");
  const codeOf = (m: Message) => codeIn(textOf(m)) ?? (m.body ? codeIn(plain(m.body)) : fromBody[m.id]);
  const unread = loadBody ? waiting.filter((m) => codeOf(m) === undefined).map((m) => m.id).join("\n") : "";

  const read = useEffectEvent(() => {
    for (const message of waiting.filter((m) => unread.split("\n").includes(m.id))) {
      // Without its text the row simply has no button; opening the message reports the failure.
      loadBody?.(message).then(({ paragraphs }) => setFromBody((prev) => ({ ...prev, [message.id]: codeIn(plain(paragraphs)) })), () => {});
    }
  });
  useEffect(() => {
    if (unread) read();
  }, [unread]);

  return Object.fromEntries(waiting.flatMap((m) => {
    const code = codeOf(m);
    return code ? [[m.id, code]] : [];
  }));
}
