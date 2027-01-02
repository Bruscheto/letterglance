/** Messages between extension pages and the background worker. */
import { AssistError } from "../ai/types.ts";
import type { AssistErrorKind, JudgeInput } from "../ai/types.ts";
import type { Settings, SummaryLanguage } from "../shared/types.ts";

export const CHECK_REQUEST = { type: "check" } as const;

/** Settings asks for a notification, to see whether they get through. */
export const TEST_NOTIFICATION = "test-notification";

export function requestTestNotification(): void {
  chrome.runtime.sendMessage({ type: TEST_NOTIFICATION }).catch(() => {});
}

/** The command in the manifest that works while another app is in front. */
export const QUICK_COMMAND = "open-anywhere";
/** The popup's page when it has a window of its own. */
export const QUICK_PAGE = "index.html?window";

/** The shortcut was pressed in the popup's own window. */
export const QUICK_CLOSE = "quick-close";

export function requestQuickClose(): void {
  chrome.runtime.sendMessage({ type: QUICK_CLOSE }).catch(() => {});
}

/** The open popup found new mail; the worker chimes once per message, whoever noticed it first. */
export const MAIL_ARRIVED = "mail-arrived";

export function announceArrivals(ids: string[], sound: Settings["mailSound"]): void {
  chrome.runtime.sendMessage({ type: MAIL_ARRIVED, ids, sound }).catch(() => {});
}

/** Asks the background worker to check mail now (for example right after marking mail read). */
export function requestCheck(): void {
  chrome.runtime.sendMessage(CHECK_REQUEST).catch(() => {});
}

/** The open popup asks the worker to judge mail over a port with this name. */
export const JUDGE_PORT = "judge";

export interface JudgeRequest {
  /** The setup the popup shows (setupIdOf); nothing is sent under another one. */
  setup: string;
  language: SummaryLanguage;
  /** What to send about each message, by the key its judgement is stored under. */
  items: { key: string; input: JudgeInput }[];
}

/** Judgements themselves go to session memory. */
export interface JudgeReply {
  error?: { kind: AssistErrorKind; message: string };
}

/** Resolves when every message has an answer in session memory. */
export function requestJudging(request: JudgeRequest): Promise<void> {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: JUDGE_PORT });
    port.onMessage.addListener(({ error }: JudgeReply) => {
      port.disconnect();
      if (error) reject(new AssistError(error.kind, error.message));
      else resolve();
    });
    port.onDisconnect.addListener(() => reject(new AssistError("failed", "The background worker stopped")));
    port.postMessage(request);
  });
}

/** Judging was turned off or Assist removed: the worker drops what it remembers. */
export const FORGET_JUDGED = "forget-judged";

export function requestForgetJudged(): void {
  chrome.runtime.sendMessage({ type: FORGET_JUDGED }).catch(() => {});
}
