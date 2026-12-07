import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { snoozeOptions } from "./model.js";
import { snoozeTime } from "./time.js";

export function IconButton({ label, shortcut, className = "", children, ...props }) {
  const title = shortcut ? `${label} (${shortcut})` : label;
  return (
    <button type="button" className={"icon-btn " + className} aria-label={label} title={title} {...props}>
      {children}
    </button>
  );
}

export function Swatch({ color }) {
  return <span className="swatch" data-color={color} aria-hidden="true" />;
}

export function Kbd({ children }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function SnoozeMenu({ onPick, onClose }) {
  const ref = useRef(null);
  const [up, setUp] = useState(false);

  // Open upward when the menu would run past the bottom of the scrolling list.
  useLayoutEffect(() => {
    const menu = ref.current;
    const bounds = menu?.closest(".scroll, .peek")?.getBoundingClientRect();
    if (bounds && menu.getBoundingClientRect().bottom > bounds.bottom - 4) setUp(true);
  }, []);

  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    function onPointer(event) {
      if (!ref.current?.contains(event.target)) onClose();
    }
    function onKey(event) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  return (
    <div className={"menu" + (up ? " menu-up" : "")} role="menu" aria-label="Snooze until" ref={ref}>
      {snoozeOptions().map((option) => (
        <button key={option.id} type="button" role="menuitem" onClick={() => onPick(option.id)}>
          <span>{option.label}</span>
          <span className="menu-detail">{snoozeTime(option.until)}</span>
        </button>
      ))}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
