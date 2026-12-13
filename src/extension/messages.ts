/** Messages between extension pages and the background worker. */
import type { Settings } from "../shared/types.ts";

export const CHECK_REQUEST = { type: "check" } as const;

/** Settings asks for a notification, to see whether they get through. */
export const TEST_NOTIFICATION = "test-notification";

export function requestTestNotification(): void {
  chrome.runtime.sendMessage({ type: TEST_NOTIFICATION }).catch(() => {});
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
