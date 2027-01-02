/**
 * The popup as a small window of its own, for the shortcut that works in other apps: Chrome only attaches the
 * toolbar popup to a browser window in front. There is one such window at a time.
 */
import { QUICK_PAGE, requestQuickClose } from "./messages.ts";

const WINDOW_KEY = "lg:quickWindow";
/** About the medium popup. The page fits the window to the popup once it has rendered. */
const SIZE = { width: 440, height: 626 };
/** Where the toolbar popup would open: under the toolbar, near the window's right edge. */
const TOOLBAR_HEIGHT = 84;
const EDGE = 16;

async function openWindow(): Promise<chrome.windows.Window | undefined> {
  const id = (await chrome.storage.session.get(WINDOW_KEY))[WINDOW_KEY];
  return typeof id === "number" ? chrome.windows.get(id).catch(() => undefined) : undefined;
}

async function besideToolbar(): Promise<{ left: number; top: number } | undefined> {
  const browser = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => undefined);
  if (!browser || browser.state === "minimized" || browser.left === undefined || browser.top === undefined || !browser.width) return undefined;
  return { left: Math.max(browser.left, browser.left + browser.width - SIZE.width - EDGE), top: browser.top + TOOLBAR_HEIGHT };
}

async function toggle(): Promise<void> {
  const current = await openWindow();
  if (current?.id !== undefined) {
    // The page closes itself, so it can stay when a reply is being written.
    if (current.focused) requestQuickClose();
    else await chrome.windows.update(current.id, { focused: true });
    return;
  }
  const options = { url: chrome.runtime.getURL(QUICK_PAGE), type: "popup", focused: true, ...SIZE } as const;
  const place = await besideToolbar();
  // Chrome refuses a position that is mostly off screen, for example after a display was unplugged.
  const created = await chrome.windows.create({ ...options, ...place }).catch((error: unknown) => {
    if (!place) throw error;
    return chrome.windows.create(options);
  });
  await chrome.storage.session.set({ [WINDOW_KEY]: created?.id });
}

let last: Promise<void> = Promise.resolve();

/** Opens the window, brings it to the front, or closes it when it is in front already. Quick presses take turns. */
export function toggleQuickWindow(): Promise<void> {
  const next = last.then(toggle);
  last = next.catch(() => {});
  return next;
}
