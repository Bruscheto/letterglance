import { useEffect, useLayoutEffect, useRef } from "react";
import { QUICK_CLOSE } from "../extension/messages.ts";

/** The popup runs in a window of its own (src/extension/quickWindow.ts), which Chrome doesn't size or close for it. */
const isQuickWindow = typeof chrome !== "undefined" && Boolean(chrome.runtime?.id) && new URLSearchParams(location.search).has("window");

/** Escape with nothing left to go back from. Chrome does this itself for the toolbar popup. */
export function closeQuickWindow(): void {
  if (isQuickWindow) window.close();
}

interface QuickWindowState {
  /** A reply has text in it that closing would lose. */
  writing: boolean;
  /** Settings stays open when the user leaves, for example to copy an API key. */
  inSettings: boolean;
}

/** Fits the window to the popup, and closes it when the user moves on, like the toolbar popup. */
export function useQuickWindow(state: QuickWindowState): void {
  const latest = useRef(state);
  latest.current = state;

  useLayoutEffect(() => {
    if (!isQuickWindow) return undefined;
    const fit = () => {
      const { width, height } = document.body.getBoundingClientRect();
      window.resizeTo(Math.ceil(width) + window.outerWidth - window.innerWidth, Math.ceil(height) + window.outerHeight - window.innerHeight);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isQuickWindow) return undefined;
    const onLeave = () => {
      if (!latest.current.writing && !latest.current.inSettings) window.close();
    };
    const onMessage = (message: unknown) => {
      if ((message as { type?: string } | null)?.type === QUICK_CLOSE && !latest.current.writing) window.close();
    };
    window.addEventListener("blur", onLeave);
    chrome.runtime.onMessage.addListener(onMessage);
    return () => {
      window.removeEventListener("blur", onLeave);
      chrome.runtime.onMessage.removeListener(onMessage);
    };
  }, []);
}
