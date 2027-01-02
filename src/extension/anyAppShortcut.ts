/** What Chrome says about the shortcut that opens Letterglance from other apps. */
import { QUICK_COMMAND } from "./messages.ts";

/** The web prototype has no shortcut. */
export const hasAnyAppShortcut = typeof chrome !== "undefined" && Boolean(chrome.commands);

export interface AnyAppShortcut {
  /** As Chrome writes them; empty when unset, for example because another extension already had the keys. */
  keys: string;
  /** What Chrome's page calls the command, in Chrome's language. */
  name: string;
}

let known: AnyAppShortcut | null = null;

/** The last answer. The popup asks before its first frame, so the tip never pushes the list down later. */
export const knownAnyAppShortcut = (): AnyAppShortcut | null => known;

export async function readAnyAppShortcut(): Promise<AnyAppShortcut | null> {
  if (!hasAnyAppShortcut) return null;
  try {
    const command = (await chrome.commands.getAll()).find((c) => c.name === QUICK_COMMAND);
    known = command ? { keys: command.shortcut ?? "", name: command.description ?? "" } : null;
  } catch (error) {
    console.warn("Letterglance could not read its shortcuts", error);
  }
  return known;
}
