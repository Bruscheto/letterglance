/** Messages between extension pages and the background worker. */
export const CHECK_REQUEST = { type: "check" } as const;

/** Asks the background worker to check mail now (for example right after marking mail read). */
export function requestCheck(): void {
  chrome.runtime.sendMessage(CHECK_REQUEST).catch(() => {});
}
