/**
 * When "Explain what needs me" may send, and what it remembers afterwards. Pure, so the rules that keep it
 * from sending the same messages again are testable without a provider or a popup.
 *
 * Kept in chrome.storage.session (memory) for the browser session: lines that came back, messages that were
 * tried and came back unusable, and a pause after an error that would only repeat.
 */
import { MAX_ASKS } from "./prompts.ts";
import type { AssistErrorKind } from "./types.ts";

/** After the provider says it is busy or out of credit, wait this long before asking again. */
export const BUSY_PAUSE_MS = 10 * 60_000;

export interface ExplainPause {
  /** "key": until the user changes the key, model or consent. "busy": until `until`. */
  kind: "key" | "busy";
  /** The setup the key pause belongs to; a new setup lifts it. */
  setup: string;
  until: number;
}

export interface ExplainMemory {
  /** Cache key ("provider:model:messageId") to the line shown for that message. */
  lines: Record<string, string>;
  /** Cache keys that were sent and came back without a usable line: not sent again this session. */
  tried: string[];
  pause: ExplainPause | null;
}

export const EMPTY_MEMORY: ExplainMemory = { lines: {}, tried: [], pause: null };

/** Reads what was stored, dropping anything malformed. */
export function parseMemory(value: unknown): ExplainMemory {
  if (typeof value !== "object" || value === null) return EMPTY_MEMORY;
  const v = value as Record<string, unknown>;
  const lines = typeof v.lines === "object" && v.lines !== null
    ? Object.fromEntries(Object.entries(v.lines as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"))
    : {};
  const tried = Array.isArray(v.tried) ? v.tried.filter((k): k is string => typeof k === "string") : [];
  const p = v.pause as Record<string, unknown> | null | undefined;
  const pause = p && (p.kind === "key" || p.kind === "busy") && typeof p.setup === "string" && typeof p.until === "number"
    ? { kind: p.kind, setup: p.setup, until: p.until } as ExplainPause
    : null;
  return { lines, tried, pause };
}

export function isPaused(memory: ExplainMemory, setup: string, now: number): boolean {
  const { pause } = memory;
  if (!pause) return false;
  return pause.kind === "key" ? pause.setup === setup : now < pause.until;
}

interface Candidate {
  id: string;
  receivedAt: number;
}

/**
 * The messages to send now: the newest few that have no line, were not tried, and are not in flight. Nothing
 * while paused.
 */
export function pickToExplain<T extends Candidate>(messages: T[], keyOf: (id: string) => string, memory: ExplainMemory,
  inFlight: ReadonlySet<string>, setup: string, now: number): T[] {
  if (isPaused(memory, setup, now)) return [];
  return [...messages].sort((a, b) => b.receivedAt - a.receivedAt).slice(0, MAX_ASKS).filter((m) => {
    const key = keyOf(m.id);
    return !memory.lines[key] && !memory.tried.includes(key) && !inFlight.has(key);
  });
}

/** Remembers an answer: usable lines are kept, the rest are marked tried. */
export function withAnswer(memory: ExplainMemory, keys: string[], lines: (string | null)[]): ExplainMemory {
  const found = Object.fromEntries(keys.flatMap((key, i) => (lines[i] ? [[key, lines[i]]] : [])));
  const unusable = keys.filter((key, i) => !lines[i] && !memory.tried.includes(key));
  return { ...memory, lines: { ...memory.lines, ...found }, tried: [...memory.tried, ...unusable] };
}

/**
 * Remembers a failure. A rejected key or an unusable model pauses until the setup changes; a busy provider
 * pauses for a while; offline tries again next time; anything else marks these messages tried.
 */
export function withFailure(memory: ExplainMemory, keys: string[], kind: AssistErrorKind, setup: string, now: number): ExplainMemory {
  if (kind === "auth" || kind === "model") return { ...memory, pause: { kind: "key", setup, until: 0 } };
  if (kind === "busy") return { ...memory, pause: { kind: "busy", setup, until: now + BUSY_PAUSE_MS } };
  if (kind === "offline") return memory;
  return withAnswer(memory, keys, keys.map(() => null));
}
