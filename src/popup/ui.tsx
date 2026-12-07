import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { snoozeOptions } from "../shared/model.ts";
import { snoozeTime } from "../shared/time.ts";
import type { AccountColor, SnoozeOptionId } from "../shared/types.ts";

const MENU_EDGE_PX = 4;

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  shortcut?: string;
  children: ReactNode;
}

export function IconButton({ label, shortcut, className = "", children, ...props }: IconButtonProps) {
  return (
    <button type="button" className={"icon-btn " + className} aria-label={label} title={shortcut ? `${label} (${shortcut})` : label} {...props}>
      {children}
    </button>
  );
}

export function Swatch({ color }: { color: AccountColor | undefined }) {
  return <span className="swatch" data-color={color} aria-hidden="true" />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

interface SnoozeMenuProps {
  onPick: (option: SnoozeOptionId) => void;
  onClose: () => void;
}

export function SnoozeMenu({ onPick, onClose }: SnoozeMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [up, setUp] = useState(false);

  // Open upward when the menu would run past the bottom of the scrolling list.
  useLayoutEffect(() => {
    const menu = ref.current;
    const bounds = menu?.closest(".scroll, .peek")?.getBoundingClientRect();
    if (menu && bounds && menu.getBoundingClientRect().bottom > bounds.bottom - MENU_EDGE_PX) setUp(true);
  }, []);

  // Focus once on open; read onClose through a ref so parent re-renders don't steal focus back.
  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) close.current();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close.current();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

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
