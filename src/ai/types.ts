/** Assist: bring-your-own-key language model help for search, summaries and replies. */
import type { Judgement } from "../shared/glance.ts";
import type { SummaryDetail, SummaryLanguage } from "../shared/types.ts";

export type AssistProvider = "openai" | "anthropic";

export type AssistTask = "query" | "summary" | "replies" | "judge";

/** What a provider may receive about one message: never ids, labels or other mail. */
export interface AssistMessage {
  from: string;
  subject: string;
  body: string;
}

/** What "Let Assist judge what needs me" sends per message: the preview Gmail already made, never the body. */
export interface JudgeInput {
  from: string;
  subject: string;
  preview: string;
  /** "2026-12-11, 3 days ago". */
  arrived: string;
  /** How the message relates to the user, in fixed words. */
  facts: string[];
}

export interface CompletionRequest {
  task: AssistTask;
  system: string;
  user: string;
  /** A JSON schema the reply must follow; providers return the parsed object. */
  schema: Record<string, unknown>;
}

/** One structured call to a provider. Throws AssistError. */
export type Complete = (request: CompletionRequest) => Promise<unknown>;

/** The user's Assist options from Settings. */
export interface AssistPrefs {
  language: SummaryLanguage;
  detail: SummaryDetail;
  /** The user's own words for summaries and reply suggestions; "" for none. */
  instructions: string;
}

export interface Assistant {
  toQuery(text: string, today: Date): Promise<string>;
  summarize(message: AssistMessage, prefs: AssistPrefs): Promise<string>;
  /** Replies always match the email's language, since they go to its sender. */
  suggestReplies(message: AssistMessage, instructions: string): Promise<string[]>;
  /** The kind of each message, in order; null where the answer was unusable. */
  judge(messages: JudgeInput[], language: SummaryLanguage): Promise<(Judgement | null)[]>;
}

/** "model": the account can't use the chosen model. "request": the provider rejected the request; the message says why. */
export type AssistErrorKind = "auth" | "busy" | "offline" | "model" | "request" | "refused" | "invalid" | "failed";

export class AssistError extends Error {
  readonly kind: AssistErrorKind;

  constructor(kind: AssistErrorKind, message: string = kind) {
    super(message);
    this.name = "AssistError";
    this.kind = kind;
  }
}

/** Stored in chrome.storage.local under its own key, apart from settings. */
export interface AssistConfig {
  provider: AssistProvider;
  model: string;
  apiKey: string;
  /** The consent text version the user agreed to. */
  consentVersion: number;
  consentedAt: number;
  /** "Let Assist judge what needs me" is on: turning it on is the consent to its own text. */
  judge?: boolean;
}
