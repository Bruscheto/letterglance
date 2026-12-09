/** Fixed Assist answers for the web preview. Makes no network request and accepts any key. */
import type { Complete, CompletionRequest } from "./types.ts";

const LATENCY_MS = 1100;

const SAMPLE_REPLIES = [
  "Thanks, that works for me.",
  "Thanks! Could you send a little more detail before I decide?",
  "I can't get to this right now. Can we pick it up next week?",
];

/** The description line of a search request, which the mock returns as the query. */
const description = (user: string): string => user.split("\n").find((line) => line.startsWith("Description: "))?.slice(13) ?? user;

function subjectOf(user: string): string {
  return user.split("\n").find((line) => line.startsWith("Subject: "))?.slice(9) ?? "this message";
}

/** One sample line per numbered email: the first sentence of its preview, standing in for the model's line. */
function sampleAsks(user: string): { asks: { n: number; ask: string }[] } {
  const previews = user.split("\n").filter((line) => line.startsWith("Preview: ")).map((line) => line.slice(9));
  const firstSentence = (text: string) => (text.match(/^.*?[.?!](\s|$)/)?.[0] ?? text).trim();
  return { asks: previews.map((preview, i) => ({ n: i + 1, ask: firstSentence(preview).slice(0, 120) })) };
}

function answer({ task, system, user }: CompletionRequest): unknown {
  if (task === "query") return { query: description(user).trim() };
  if (task === "asks") return sampleAsks(user);
  if (task === "replies") return { replies: SAMPLE_REPLIES };
  if (system.includes("up to five short points")) {
    return { summary: `- A sample detailed summary of “${subjectOf(user)}”.\n- With your own key, the provider you chose writes these points.\n- Dates and amounts stay exact.` };
  }
  return { summary: `A sample summary of “${subjectOf(user)}”. With your own key, the provider you chose writes this from the message.` };
}

export const mockCompletion: Complete = (request) =>
  new Promise((resolve) => setTimeout(() => resolve(answer(request)), LATENCY_MS));
