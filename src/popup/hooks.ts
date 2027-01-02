import { useEffect, useRef, useState } from "react";

type Bindings = Record<string, (event: KeyboardEvent) => void>;

/** Chrome reports keys that go to an input method (pinyin, kana) with this code. */
const IME_KEY_CODE = 229;

/**
 * True while an input method is composing: Enter picks a candidate and Escape cancels it, so neither may submit,
 * close or trigger a shortcut.
 */
export function isComposing(event: KeyboardEvent | { nativeEvent: KeyboardEvent }): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event;
  return native.isComposing || native.keyCode === IME_KEY_CODE;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * Binds single-key shortcuts while `enabled`. Keys are matched on `event.key` lower-cased; "mod+z" matches
 * Cmd/Ctrl+Z and "shift+r" a shifted letter (symbols such as "?" and "*" match as typed). Keys typed into fields
 * are ignored.
 */
export function useShortcuts(bindings: Bindings, enabled = true): void {
  const latest = useRef(bindings);
  latest.current = bindings;

  useEffect(() => {
    if (!enabled) return undefined;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector("dialog[open]") || isTyping(event.target) || event.altKey || isComposing(event)) return;
      const mod = event.metaKey || event.ctrlKey;
      const shifted = event.shiftKey && /^[a-z]$/i.test(event.key);
      const key = (mod ? "mod+" : "") + (shifted ? "shift+" : "") + event.key.toLowerCase();
      if (mod && key !== "mod+z") return;
      if (key === "enter" && event.target instanceof HTMLElement && event.target.closest("button, a")) return;
      const handler = latest.current[key];
      if (!handler) return;
      event.preventDefault();
      // A shortcut moves on from whatever button was last clicked, so its focus ring shouldn't linger there.
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      handler(event);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

/** Changes closer together than this are one run, as when R or J is pressed again and again. */
export const QUICK_MS = 500;

/**
 * True when `value` changed again soon after its last change. Entrance animations are skipped then: restarted on
 * every key press, a fade reads as flicker. `initially` is for a part that is itself new after a quick change.
 */
export function useQuickChange(value: unknown, initially = false): boolean {
  const [last, setLast] = useState(() => ({ value, at: performance.now(), quick: initially }));
  if (Object.is(value, last.value)) return last.quick;
  const at = performance.now();
  const quick = at - last.at < QUICK_MS;
  setLast({ value, at, quick });
  return quick;
}

/** The current time, refreshed on an interval so "Checked 2 min ago" stays true. */
export function useNow(interval = 30_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}

/** Dismisses a toast after a delay; Undo toasts stay longer than confirmations. */
export function useToastTimeout(toast: { key: number; info?: boolean; holdMs?: number } | null, dismiss: () => void, undoMs: number,
  noticeMs: number): void {
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(dismiss, toast.info ? noticeMs : Math.max(undoMs, toast.holdMs ?? 0));
    return () => clearTimeout(timer);
  }, [toast, dismiss, undoMs, noticeMs]);
}
