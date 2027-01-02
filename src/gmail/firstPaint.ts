/**
 * What the popup shows before its code has run. public/boot.js reads both: the frame (size and color, kept in
 * localStorage so it applies synchronously) and the paint (the inbox's last markup, kept in session memory with
 * the rest of the cached mail). Both are dropped from the page once React has rendered the real popup.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { MailStatus, SizeId, Theme } from "../shared/types.ts";
import { writePaint } from "../shared/store.ts";

const FRAME_KEY = "lg:frame";
const PAINT_ID = "paint";
const SAVE_DELAY_MS = 400;
/** Row and overlay states that belong to the moment, not to the next opening. */
const TRANSIENT = [".new-pill", ".departing-paper", ".fold-demo", ".preview-copy", ".menu", ".sheet-scrim", ".hint", ".row-check"];
const TRANSIENT_CLASSES = ["expanded", "is-active", "is-fresh", "is-leaving", "has-menu", "is-scrolled", "is-spinning", "is-selected"];

function popupElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>("#root > .lg");
}

/** The inbox as the next opening starts: null drops the paint, undefined keeps the last one (a list or search is open). */
function inboxMarkup(popup: HTMLElement): string | null | undefined {
  if (popup.dataset.view !== "inbox") return null;
  if (popup.querySelector(".view-inbox:not([data-mode='inbox']), .head-search, .head-select")) return undefined;
  const copy = popup.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(TRANSIENT.join(",")).forEach((el) => el.remove());
  const quick = copy.querySelector<HTMLElement>(".account-quick");
  if (quick) {
    quick.classList.remove("account-quick");
    quick.inert = true;
    const trigger = quick.nextElementSibling;
    const label = trigger?.querySelector(".account-label");
    if (label && trigger?.ariaLabel) label.textContent = trigger.ariaLabel;
  }
  copy.querySelectorAll(".is-fresh .row-main").forEach((el) => el.removeAttribute("aria-description"));
  copy.querySelectorAll(TRANSIENT_CLASSES.map((c) => "." + c).join(",")).forEach((el) => el.classList.remove(...TRANSIENT_CLASSES));
  copy.querySelectorAll("[data-flight]").forEach((el) => el.removeAttribute("data-flight"));
  copy.querySelectorAll('.priority [aria-expanded="true"], [aria-haspopup="menu"][aria-expanded="true"]').forEach((el) => el.setAttribute("aria-expanded", "false"));
  return copy.outerHTML;
}

/** Removes the boot frame and paint as soon as the real popup is on the page. */
export function useDropBootPaint(): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.minWidth = root.style.minHeight = "";
    document.getElementById(PAINT_ID)?.remove();
    // Only the persistent body fades in. Keep later navigation and verdict changes animated.
    const popup = popupElement();
    if (!popup) return;
    for (const animation of popup.getAnimations({ subtree: true })) {
      if (animation instanceof CSSAnimation && ["lg-open", "title-change"].includes(animation.animationName)) {
        animation.finish();
      }
    }
  }, []);
}

/** Keeps the frame and the inbox paint up to date for the next opening. */
export function useSaveBootPaint(status: MailStatus, size: SizeId, theme: Theme): void {
  const lastFrame = useRef<string | null>(null);
  const frameKey = `${status}:${size}:${theme}`;
  useLayoutEffect(() => {
    if (lastFrame.current === frameKey) return;
    const popup = popupElement();
    if (!popup) return;
    lastFrame.current = frameKey;
    const { width, height } = document.body.getBoundingClientRect();
    const background = getComputedStyle(popup).backgroundColor;
    document.documentElement.style.background = background;
    localStorage.setItem(FRAME_KEY, JSON.stringify({ width, height, background }));
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      const popup = popupElement();
      if (!popup) return;
      const markup = inboxMarkup(popup);
      if (markup === undefined) return;
      writePaint(markup).catch((error: unknown) => console.warn("Letterglance could not keep the inbox paint", error));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  });
}
