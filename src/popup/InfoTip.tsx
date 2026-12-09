import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Info } from "@phosphor-icons/react";
import { useI18n } from "../i18n/react.tsx";

const GAP_PX = 4;
const INSET_PX = 8;
/** Below this much room under the icon, the tip opens upward. */
const MIN_ROOM_BELOW_PX = 96;

/**
 * Where the tip goes, in the popup's own (unzoomed) pixels. It is drawn on the popup itself, not inside the card, so
 * neither the card nor the scrolling Settings can clip it. In a switch row it spans the row; elsewhere it hangs from
 * the icon's right edge.
 */
function placeTip(button: HTMLElement): CSSProperties | null {
  const popup = button.closest<HTMLElement>(".lg");
  if (!popup) return null;
  const zoom = parseFloat(getComputedStyle(popup).zoom) || 1;
  const box = popup.getBoundingClientRect();
  const icon = button.getBoundingClientRect();
  const visible = (button.closest(".settings-scroll, .sheet-body") ?? popup).getBoundingClientRect();
  // Scrolled out of view: no tip hanging by an icon nobody can see.
  if (icon.bottom <= visible.top || icon.top >= visible.bottom) return null;
  const above = visible.bottom - icon.bottom < MIN_ROOM_BELOW_PX * zoom;
  const vertical = above ? { bottom: (box.bottom - icon.top) / zoom + GAP_PX } : { top: (icon.bottom - box.top) / zoom + GAP_PX };
  const row = button.closest<HTMLElement>(".setting")?.getBoundingClientRect();
  const horizontal = row
    ? { left: (row.left - box.left) / zoom + INSET_PX, right: (box.right - row.right) / zoom + INSET_PX, width: "auto", maxWidth: "none" }
    : { right: (box.right - icon.right) / zoom - GAP_PX, maxWidth: `min(240px, ${(icon.right - box.left) / zoom - INSET_PX}px)` };
  return { ...vertical, ...horizontal };
}

/**
 * Help for a control, one hover or keyboard focus away so Settings shows controls rather than paragraphs. Plain text
 * only: nothing in a tip needs a click. Esc hides it. While Settings scrolls (focusing an icon can scroll it into
 * view) the tip follows its icon.
 */
export function InfoTip({ label, text }: { label: string; text: string }) {
  const { t } = useI18n();
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const show = () => setPlace(ref.current && placeTip(ref.current));
  const hide = () => setPlace(null);

  const open = place !== null;
  useEffect(() => {
    if (!open) return undefined;
    const follow = () => setPlace(ref.current && placeTip(ref.current));
    window.addEventListener("scroll", follow, true);
    return () => window.removeEventListener("scroll", follow, true);
  }, [open]);

  const popup = ref.current?.closest<HTMLElement>(".lg");
  return (
    <span className="info-tip">
      <button ref={ref} type="button" className="info-btn" aria-label={t("common.about", { label })} aria-describedby={id}
        onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !place) return;
          e.stopPropagation();
          hide();
        }}>
        <Info size={14} aria-hidden="true" />
      </button>
      {/* Read by screen readers as the icon's description, shown or not. */}
      <span id={id} hidden>{text}</span>
      {place && popup && createPortal(<span className="info-pop" aria-hidden="true" style={place}>{text}</span>, popup)}
    </span>
  );
}
