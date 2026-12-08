/** OpenAI through the user's own API key. Loaded with import() only when Assist uses OpenAI. */
import OpenAI from "openai";
import { AssistError } from "./types.ts";
import type { Complete } from "./types.ts";

const MAX_OUTPUT_TOKENS = 16_000;

function toAssistError(error: unknown): AssistError {
  if (error instanceof AssistError) return error;
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) return new AssistError("auth");
  if (error instanceof OpenAI.RateLimitError || error instanceof OpenAI.InternalServerError) return new AssistError("busy");
  if (error instanceof OpenAI.APIConnectionError) return new AssistError("offline");
  if (error instanceof OpenAI.NotFoundError) return new AssistError("model", error.message);
  if (error instanceof OpenAI.BadRequestError || error instanceof OpenAI.UnprocessableEntityError) return new AssistError("request", error.message);
  if (error instanceof SyntaxError) return new AssistError("invalid");
  return new AssistError("failed", error instanceof Error ? error.message : "failed");
}

export function openaiCompletion(apiKey: string, model: string): Complete {
  // The key is the user's own and goes only to api.openai.com from this browser.
  const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });
  return async ({ task, system, user, schema }) => {
    try {
      const response = await client.responses.create({
        model,
        instructions: system,
        input: user,
        max_output_tokens: MAX_OUTPUT_TOKENS,
        reasoning: { effort: "low" },
        store: false,
        text: { format: { type: "json_schema", name: task, schema, strict: true } },
      });
      const refused = response.output.some((item) => item.type === "message" && item.content.some((part) => part.type === "refusal"));
      if (refused) throw new AssistError("refused");
      if (response.status === "incomplete" || !response.output_text) throw new AssistError("invalid");
      return JSON.parse(response.output_text) as unknown;
    } catch (error) {
      throw toAssistError(error);
    }
  };
}
