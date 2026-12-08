/**
 * What the popup shows before its code has run. public/boot.js reads both: the frame (size and color, kept in
 * localStorage so it applies synchronously) and the paint (the inbox's last markup, kept in session memory with
 * the rest of the cached mail). Both are dropped from the page once React has rendered the real popup.
 */
import { useEffect, useLayoutEffect } from "react";
import { writePaint } from "../shared/store.ts";

const FRAME_KEY = "lg:frame";
const PAINT_ID = "paint";
const SAVE_DELAY_MS = 400;
/** Row and overlay states that belong to the moment, not to the next opening. */
const TRANSIENT = [".new-pill-wrap", ".menu", ".sheet-scrim", ".hint", ".new-tag", ".row-check"];
const TRANSIENT_CLASSES = ["is-active", "is-fresh", "is-leaving", "has-menu", "is-scrolled", "is-spinning", "is-selected"];

function popupElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>("#root > .lg");
}

/** The inbox as the next opening starts: null drops the paint, undefined keeps the last one (a list or search is open). */
function inboxMarkup(popup: HTMLElement): string | null | undefined {
  if (popup.dataset.view !== "inbox") return null;
  if (popup.querySelector(".view-inbox:not([data-mode='inbox']), .head-search, .head-select")) return undefined;
  const copy = popup.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(TRANSIENT.join(",")).forEach((el) => el.remove());
  copy.querySelectorAll(TRANSIENT_CLASSES.map((c) => "." + c).join(",")).forEach((el) => el.classList.remove(...TRANSIENT_CLASSES));
  return copy.outerHTML;
}

/** Removes the boot frame and paint as soon as the real popup is on the page. */
export function useDropBootPaint(): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.minWidth = root.style.minHeight = root.style.background = "";
    document.getElementById(PAINT_ID)?.remove();
  }, []);
}

/** Keeps the frame and the inbox paint up to date for the next opening. */
export function useSaveBootPaint(...deps: unknown[]): void {
  useLayoutEffect(() => {
    const popup = popupElement();
    if (!popup) return;
    const { width, height } = document.body.getBoundingClientRect();
    localStorage.setItem(FRAME_KEY, JSON.stringify({ width, height, background: getComputedStyle(popup).backgroundColor }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the frame changes only with these
  }, deps);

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
