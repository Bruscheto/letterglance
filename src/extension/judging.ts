/**
 * Runs "Let Assist judge what needs me" for the popup. The popup decides what to ask and nothing is sent unless it is
 * open, but the worker waits for the answer: closing the popup early no longer throws an answer away and sends the
 * same mail again on the next opening.
 */
import { directCompletion } from "../ai/direct.ts";
import { EMPTY_MEMORY, inBatches, isPaused, withAnswer, withFailure } from "../ai/judge.ts";
import type { JudgeMemory } from "../ai/judge.ts";
import { makeAssistant } from "../ai/prompts.ts";
import { JUDGED_KEY, isEnabled, readAssistStart, readMemory, setupIdOf } from "../ai/session.ts";
import { AssistError } from "../ai/types.ts";
import type { JudgeReply, JudgeRequest } from "./messages.ts";

/** Chrome stops a worker after 30 seconds without an event; any API call counts as one. */
const KEEP_ALIVE_MS = 20_000;

/** Messages on their way, by cache key. A popup that opens meanwhile waits for the same answer. */
let waiting = new Map<string, Promise<void>>();
/** Counts how often judgements were cleared, so an answer still on its way then isn't remembered. */
let cleared = 0;
let writing: Promise<void> = Promise.resolve();

/** One change at a time, each on what the last one stored. */
function remember(update: (memory: JudgeMemory) => JudgeMemory): Promise<void> {
  const next = writing.then(async () => chrome.storage.session.set({ [JUDGED_KEY]: update(await readMemory()) }));
  writing = next.catch((error: unknown) => console.warn("Letterglance could not keep Assist judgements", error));
  return writing;
}

export function forgetJudged(): Promise<void> {
  cleared += 1;
  waiting = new Map();
  return remember(() => EMPTY_MEMORY);
}

/** Resolves once every message asked about has an answer, whoever asked first. Throws the first failure. */
export async function judgeForPopup({ setup, language, items }: JudgeRequest, isOpen: () => boolean): Promise<void> {
  const start = await readAssistStart();
  const { config, memory } = start;
  // The popup can be a moment behind Settings in another window.
  if (!config?.judge || !isEnabled(start) || setupIdOf(config) !== setup) return;
  // From here to `waiting.set` nothing waits, so two popups can't both send a message.
  const own = waiting;
  const asked = cleared;
  const isOpenItem = ({ key }: JudgeRequest["items"][number]) => !memory.judged[key] && !memory.tried.includes(key) && !own.has(key);
  const fresh = isPaused(memory, setup, Date.now()) ? [] : items.filter(isOpenItem);
  const assistant = makeAssistant(directCompletion(config, isOpen));
  const keep = (update: (memory: JudgeMemory) => JudgeMemory) => remember((current) => (cleared === asked ? update(current) : current));
  for (const batch of inBatches(fresh)) {
    const keys = batch.map((item) => item.key);
    /** Each batch is remembered as it answers, whatever happens to the others. */
    const answer = assistant.judge(batch.map((item) => item.input), language)
      .then((judgements) => keep((current) => withAnswer(current, keys, judgements)), async (error: unknown) => {
        await keep((current) => withFailure(current, keys, error instanceof AssistError ? error.kind : "failed", setup, Date.now()));
        throw error;
      })
      .finally(() => keys.forEach((key) => own.delete(key)));
    keys.forEach((key) => own.set(key, answer));
  }
  const answers = new Set(items.flatMap(({ key }) => own.get(key) ?? []));
  if (!answers.size) return;
  const alive = setInterval(() => void chrome.runtime.getPlatformInfo(), KEEP_ALIVE_MS);
  try {
    const failure = (await Promise.allSettled(answers)).find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
  } finally {
    clearInterval(alive);
  }
}

/** One port per request. It closes with the popup, which is how the worker knows not to send anything more. */
export function serveJudging(port: chrome.runtime.Port): void {
  let isOpen = true;
  port.onDisconnect.addListener(() => {
    isOpen = false;
  });
  const reply = (message: JudgeReply) => {
    if (isOpen) port.postMessage(message);
  };
  port.onMessage.addListener((request: JudgeRequest) => {
    judgeForPopup(request, () => isOpen).then(() => reply({}), (error: unknown) => {
      const { kind, message } = error instanceof AssistError ? error : new AssistError("failed");
      reply({ error: { kind, message } });
    });
  });
}
