/**
 * Judging, sent by the background worker. A worker can't load the provider SDKs on demand, and bundling them would
 * make every 30-second check read hundreds of kilobytes, so this is the one request written by hand.
 * Keep it in step with openai.ts and anthropic.ts, including the API version the Anthropic SDK sends.
 *
 * The answer is streamed: Chrome stops a worker whose request takes 30 seconds to start answering.
 */
import { AssistError } from "./types.ts";
import type { AssistConfig, Complete, CompletionRequest } from "./types.ts";

const MAX_OUTPUT_TOKENS = 16_000;
const TIMEOUT_MS = 3 * 60_000;
/** Waits before the second and third try, when the provider is busy or the connection fails. */
const RETRY_AFTER_MS = [1000, 4000];

interface Provider {
  url: string;
  headers(apiKey: string): Record<string, string>;
  body(model: string, request: CompletionRequest): unknown;
  /** The answer's text, from the stream's events. */
  text(events: StreamEvent[]): string;
}

interface StreamEvent {
  type?: string;
  delta?: { type?: string; text?: string; stop_reason?: string };
  response?: { output?: { type: string; content?: { type: string; text?: string }[] }[] };
}

const PROVIDERS: Record<AssistConfig["provider"], Provider> = {
  openai: {
    url: "https://api.openai.com/v1/responses",
    headers: (apiKey) => ({ Authorization: "Bearer " + apiKey }),
    body: (model, { task, system, user, schema }) => ({
      model, instructions: system, input: user, max_output_tokens: MAX_OUTPUT_TOKENS, reasoning: { effort: "low" }, store: false,
      text: { format: { type: "json_schema", name: task, schema, strict: true } },
    }),
    text(events) {
      const response = events.find((e) => e.type === "response.completed")?.response;
      if (!response) throw new AssistError(events.some((e) => e.type === "response.incomplete") ? "invalid" : "busy");
      const parts = (response.output ?? []).flatMap((item) => (item.type === "message" ? item.content ?? [] : []));
      if (parts.some((part) => part.type === "refusal")) throw new AssistError("refused");
      return parts.map((part) => (part.type === "output_text" ? part.text ?? "" : "")).join("");
    },
  },
  anthropic: {
    url: "https://api.anthropic.com/v1/messages",
    headers: (apiKey) => ({ "x-api-key": apiKey, "anthropic-version": "2026-10-21", "anthropic-dangerous-direct-browser-access": "true" }),
    body: (model, { system, user, schema }) => ({
      model, max_tokens: MAX_OUTPUT_TOKENS, system, messages: [{ role: "user", content: user }],
      output_config: { effort: "low", format: { type: "json_schema", schema } },
    }),
    text(events) {
      if (!events.some((e) => e.type === "message_stop")) throw new AssistError("busy");
      const stopped = events.findLast((e) => e.type === "message_delta")?.delta?.stop_reason;
      if (stopped === "refusal") throw new AssistError("refused");
      if (stopped === "max_tokens") throw new AssistError("invalid");
      return events.map((e) => (e.delta?.type === "text_delta" ? e.delta.text ?? "" : "")).join("");
    },
  },
};

async function httpError(response: Response): Promise<AssistError> {
  const { status } = response;
  if (status === 401 || status === 403) return new AssistError("auth");
  if (status === 408 || status === 409 || status === 429 || status >= 500) return new AssistError("busy");
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return new AssistError(status === 404 ? "model" : status === 400 || status === 422 ? "request" : "failed", body?.error?.message);
}

const eventsIn = (stream: string): StreamEvent[] =>
  stream.split(/\r?\n/).flatMap((line) => (line.startsWith("data:") && line.slice(5).trim() !== "[DONE]" ? [JSON.parse(line.slice(5)) as StreamEvent] : []));

/** Each request, a retry included, goes out only while `maySend` says so; one already on its way is read to the end. */
export function directCompletion({ provider, model, apiKey }: Pick<AssistConfig, "provider" | "model" | "apiKey">, maySend: () => boolean): Complete {
  const { url, headers, body, text } = PROVIDERS[provider];
  const ask = async (request: CompletionRequest): Promise<unknown> => {
    let stream: string;
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json", ...headers(apiKey) }, body: JSON.stringify({ ...(body(model, request) as object), stream: true }),
        credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw await httpError(response);
      stream = await response.text();
    } catch (error) {
      throw error instanceof AssistError ? error : new AssistError("offline");
    }
    try {
      return JSON.parse(text(eventsIn(stream))) as unknown;
    } catch (error) {
      throw error instanceof AssistError ? error : new AssistError("invalid");
    }
  };
  return async (request) => {
    for (let attempt = 0; ; attempt++) {
      // Nothing was sent, so it is asked again the next time the popup opens.
      if (!maySend()) throw new AssistError("offline");
      try {
        return await ask(request);
      } catch (error) {
        const { kind } = error as AssistError;
        if ((kind !== "busy" && kind !== "offline") || attempt >= RETRY_AFTER_MS.length || !maySend()) throw error;
        await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS[attempt]));
      }
    }
  };
}
