/** Who a reply goes to. The popup shows exactly the addresses this returns, and the same object is what gets sent. */
import { mailbox, senderKey } from "./glance.ts";
import type { Message, ReplyTarget, Sender } from "./types.ts";

/** Also keeps anything that could break out of a header line (spaces, line breaks, separators) out of a reply. */
const ADDRESS = /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+$/;

/**
 * An address header as people: `"Webb, Marcus" <marcus@x.com>, dana@x.com`. Commas inside quotes belong to the name,
 * comments in parentheses are skipped, and a group ("Team: a@x.com, b@x.com;") gives its members.
 */
export function parseAddressList(value = ""): Sender[] {
  const people: Sender[] = [];
  let text = "";
  let angle: string | null = null;
  let address = "";
  let quoted = false;
  let depth = 0;

  const flush = () => {
    const name = text.replace(/\s+/g, " ").trim();
    const email = (address || name).trim();
    if (ADDRESS.test(email)) people.push({ name: name || email, email });
    text = "";
    address = "";
    angle = null;
  };

  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (quoted) {
      if (char === "\\") text += value[++i] ?? "";
      else if (char === '"') quoted = false;
      else text += char;
    } else if (depth) {
      if (char === "\\") i++;
      else if (char === "(") depth++;
      else if (char === ")") depth--;
    } else if (angle !== null) {
      if (char === ">") {
        address = angle;
        angle = null;
      } else angle += char;
    } else if (char === '"') quoted = true;
    else if (char === "(") depth = 1;
    else if (char === "<") angle = "";
    else if (char === "," || char === ";") flush();
    else if (char === ":") text = "";
    else text += char;
  }
  flush();
  return people;
}

function unique(people: Sender[]): Sender[] {
  const seen = new Set<string>();
  return people.filter((person) => {
    const key = senderKey(person);
    return !seen.has(key) && Boolean(seen.add(key));
  });
}

/**
 * The sender alone, or with `all` everyone in To and Cc as well, without the user's own addresses. The sender stays
 * in To and the others go in Cc. Replying to all on the user's own message goes to the people it was sent to.
 * `all` comes back false when nobody else got the message.
 */
export function replyTarget(message: Message, own: string[], all: boolean): ReplyTarget {
  const mine = new Set(own.map(mailbox));
  const notMine = (person: Sender) => !mine.has(mailbox(person.email));
  const asked = unique(parseAddressList(message.replyTo));
  const senders = asked.length ? asked : [message.from];
  if (!all) return { all, to: senders, cc: [] };
  const taken = new Set(senders.map(senderKey));
  const others = unique(message.recipients ?? []).filter((person) => notMine(person) && !taken.has(senderKey(person)));
  if (!others.length) return { all: false, to: senders, cc: [] };
  const to = senders.filter(notMine);
  return to.length ? { all, to, cc: others } : { all, to: others, cc: [] };
}

/** Someone besides the sender got the message, so there is a choice to make. */
export const hasOthers = (message: Message, own: string[]): boolean => replyTarget(message, own, true).all;

export const everyone = ({ to, cc }: Pick<ReplyTarget, "to" | "cc">): Sender[] => [...to, ...cc];
