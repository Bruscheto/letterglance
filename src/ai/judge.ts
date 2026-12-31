/**
 * When "Let Assist judge what needs me" may send, and what it remembers afterwards. Pure, so the rules that keep it
 * from sending the same messages again are testable without a provider or a popup.
 *
 * Kept in chrome.storage.session (memory) for the browser session: judgements that came back, messages that were
 * tried and came back unusable, and a pause after an error that would only repeat.
 */
import { MAX_JUDGED } from "./prompts.ts";
import type { AssistErrorKind } from "./types.ts";
import { MAIL_KINDS } from "../shared/glance.ts";
import type { Judgement, MailKind } from "../shared/glance.ts";

/** After the provider says it is busy or out of credit, wait this long before asking again. */
export const BUSY_PAUSE_MS = 10 * 60_000;
/** Each request repeats the instructions, so fewer, larger ones cost less. */
export const JUDGE_BATCH = 25;

export interface JudgePause {
  /** "key": until the user changes the key, model or consent. "busy": until `until`. */
  kind: "key" | "busy";
  /** The setup the key pause belongs to; a new setup lifts it. */
  setup: string;
  until: number;
}

export interface JudgeMemory {
  /** Cache key ("provider:model:language:messageId") to what Assist said about that message. */
  judged: Record<string, Judgement>;
  /** Cache keys that were sent and came back without a usable judgement: not sent again this session. */
  tried: string[];
  pause: JudgePause | null;
}

export const EMPTY_MEMORY: JudgeMemory = { judged: {}, tried: [], pause: null };

function storedJudgement(value: unknown): Judgement | null {
  if (typeof value !== "object" || value === null) return null;
  const { kind, ask } = value as Record<string, unknown>;
  if (!MAIL_KINDS.includes(kind as MailKind)) return null;
  return { kind: kind as MailKind, ...(typeof ask === "string" ? { ask } : {}) };
}

/** Reads what was stored, dropping anything malformed. */
export function parseMemory(value: unknown): JudgeMemory {
  if (typeof value !== "object" || value === null) return EMPTY_MEMORY;
  const v = value as Record<string, unknown>;
  const stored = typeof v.judged === "object" && v.judged !== null ? Object.entries(v.judged) : [];
  const judged = Object.fromEntries(stored.flatMap(([key, item]): [string, Judgement][] => {
    const judgement = storedJudgement(item);
    return judgement ? [[key, judgement]] : [];
  }));
  const tried = Array.isArray(v.tried) ? v.tried.filter((k): k is string => typeof k === "string") : [];
  const p = v.pause as Record<string, unknown> | null | undefined;
  const pause = p && (p.kind === "key" || p.kind === "busy") && typeof p.setup === "string" && typeof p.until === "number"
    ? { kind: p.kind, setup: p.setup, until: p.until } as JudgePause
    : null;
  return { judged, tried, pause };
}

export function isPaused(memory: JudgeMemory, setup: string, now: number): boolean {
  const { pause } = memory;
  if (!pause) return false;
  return pause.kind === "key" ? pause.setup === setup : now < pause.until;
}

interface Candidate {
  id: string;
  receivedAt: number;
}

/**
 * The messages to send now: of the newest MAX_JUDGED across all accounts, those listed and not judged, tried or in
 * flight yet. Counting per listed account instead would send that many again for each one. Nothing while paused.
 */
export function pickToJudge<T extends Candidate>(unread: T[], listed: ReadonlySet<string>, keyOf: (id: string) => string, memory: JudgeMemory,
  inFlight: ReadonlySet<string>, setup: string, now: number): T[] {
  if (isPaused(memory, setup, now)) return [];
  return [...unread].sort((a, b) => b.receivedAt - a.receivedAt).slice(0, MAX_JUDGED).filter((m) => {
    const key = keyOf(m.id);
    return listed.has(m.id) && !memory.judged[key] && !memory.tried.includes(key) && !inFlight.has(key);
  });
}

/** Splits what is sent into requests, so one that fails doesn't lose everything. */
export function inBatches<T>(items: T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / JUDGE_BATCH) }, (_, i) => items.slice(i * JUDGE_BATCH, (i + 1) * JUDGE_BATCH));
}

/** Remembers an answer: usable judgements are kept, the rest are marked tried. */
export function withAnswer(memory: JudgeMemory, keys: string[], judgements: (Judgement | null)[]): JudgeMemory {
  const found = Object.fromEntries(keys.flatMap((key, i) => (judgements[i] ? [[key, judgements[i]]] : [])));
  const unusable = keys.filter((key, i) => !judgements[i] && !memory.tried.includes(key));
  return { ...memory, judged: { ...memory.judged, ...found }, tried: [...memory.tried, ...unusable] };
}

/**
 * Remembers a failure. A rejected key or an unusable model pauses until the setup changes; a busy provider
 * pauses for a while; offline tries again next time; anything else marks these messages tried.
 */
export function withFailure(memory: JudgeMemory, keys: string[], kind: AssistErrorKind, setup: string, now: number): JudgeMemory {
  if (kind === "auth" || kind === "model") return { ...memory, pause: { kind: "key", setup, until: 0 } };
  if (kind === "busy") return { ...memory, pause: { kind: "busy", setup, until: now + BUSY_PAUSE_MS } };
  if (kind === "offline") return memory;
  return withAnswer(memory, keys, keys.map(() => null));
}
