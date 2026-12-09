import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";
import { IconButton } from "./ui.tsx";
import { useI18n } from "../i18n/react.tsx";

interface SheetProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons under the body, primary last. */
  actions?: ReactNode;
}

/**
 * A bottom sheet over the whole popup. It takes focus when it opens and gives it back to the control that opened
 * it; Esc and a click outside close it. Esc is caught before the popup's own shortcuts, so it never also leaves the view.
 */
export function Sheet({ title, onClose, children, actions }: SheetProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      event.preventDefault();
      close.current();
    }
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const host = document.querySelector<HTMLElement>(".lg") ?? document.body;
  return createPortal(
    <div className="sheet-scrim" onClick={onClose}>
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <IconButton label={t("common.close")} shortcut="Esc" onClick={onClose}><X size={14} /></IconButton>
        </div>
        <div className="sheet-body">{children}</div>
        {actions && <div className="sheet-actions">{actions}</div>}
      </div>
    </div>,
    host,
  );
}
