import { useEffect, useRef } from "react";

function isTyping(target) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * Binds single-key shortcuts while `enabled`. Keys are matched on `event.key`
 * lower-cased; "mod+z" matches Cmd/Ctrl+Z.
 * @param {Record<string, (event: KeyboardEvent) => void>} bindings
 * @param {boolean} enabled
 */
export function useShortcuts(bindings, enabled = true) {
  const latest = useRef(bindings);
  latest.current = bindings;

  useEffect(() => {
    if (!enabled) return undefined;
    function onKey(event) {
      if (isTyping(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      if (event.altKey) return;
      const key = (mod ? "mod+" : "") + event.key.toLowerCase();
      if (mod && key !== "mod+z") return;
      const handler = latest.current[key];
      if (!handler) return;
      event.preventDefault();
      handler(event);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
