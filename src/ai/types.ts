/** Assist: bring-your-own-key language model help for search, summaries and replies. */

export type AssistProvider = "openai" | "anthropic";

export type AssistTask = "query" | "summary" | "replies" | "asks";

/** What a provider may receive about one message: never ids, labels or other mail. */
export interface AssistMessage {
  from: string;
  subject: string;
  body: string;
}

/** What "Explain what needs me" sends per message: the preview Gmail already made, never the body. */
export interface AskInput {
  from: string;
  subject: string;
  preview: string;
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

export interface Assistant {
  toQuery(text: string, today: Date): Promise<string>;
  summarize(message: AssistMessage): Promise<string>;
  suggestReplies(message: AssistMessage): Promise<string[]>;
  /** One line per message about what it asks of the user, in order; null where the answer was unusable. */
  explainAsks(messages: AskInput[]): Promise<(string | null)[]>;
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
  /** "Explain what needs me" is on: turning it on is the consent to its own text. */
  explain?: boolean;
}
