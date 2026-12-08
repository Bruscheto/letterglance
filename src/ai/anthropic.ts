/** Claude through the user's own API key. Loaded with import() only when Assist uses Claude. */
import Anthropic from "@anthropic-ai/sdk";
import { AssistError } from "./types.ts";
import type { Complete } from "./types.ts";

const MAX_TOKENS = 16_000;

function toAssistError(error: unknown): AssistError {
  if (error instanceof AssistError) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return new AssistError("auth");
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) return new AssistError("busy");
  if (error instanceof Anthropic.APIConnectionError) return new AssistError("offline");
  if (error instanceof Anthropic.NotFoundError) return new AssistError("model", error.message);
  if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.UnprocessableEntityError) return new AssistError("request", error.message);
  if (error instanceof SyntaxError) return new AssistError("invalid");
  return new AssistError("failed", error instanceof Error ? error.message : "failed");
}

export function anthropicCompletion(apiKey: string, model: string): Complete {
  // The key is the user's own and goes only to api.anthropic.com from this browser.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  return async ({ system, user, schema }) => {
    try {
      const response = await client.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { effort: "low", format: { type: "json_schema", schema } },
      });
      if (response.stop_reason === "refusal") throw new AssistError("refused");
      if (response.stop_reason === "max_tokens") throw new AssistError("invalid");
      const text = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw toAssistError(error);
    }
  };
}
