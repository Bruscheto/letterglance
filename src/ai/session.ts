/** What the popup's first frame needs from Assist, and the judgements kept in session memory. */
import { EMPTY_MEMORY, parseMemory } from "./judge.ts";
import type { JudgeMemory } from "./judge.ts";
import { CONSENT_VERSION, PROVIDER_HOSTS } from "./prompts.ts";
import { readAssist } from "./store.ts";
import type { AssistConfig, AssistProvider } from "./types.ts";

/** Written only by the background worker, so answers that arrive after the popup closed are kept and never overwritten. */
export const JUDGED_KEY = "lg:judged";

export interface AssistStart {
  config: AssistConfig | null;
  /** Chrome allows requests to the provider. */
  allowed: boolean;
  memory: JudgeMemory;
}

export const NO_ASSIST: AssistStart = { config: null, allowed: false, memory: EMPTY_MEMORY };

export const hostAllowed = (provider: AssistProvider): Promise<boolean> =>
  chrome.permissions.contains({ origins: [PROVIDER_HOSTS[provider]] });

export async function readMemory(): Promise<JudgeMemory> {
  return parseMemory((await chrome.storage.session.get(JUDGED_KEY))[JUDGED_KEY]);
}

export function subscribeMemory(listener: (memory: JudgeMemory) => void): () => void {
  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "session" && changes[JUDGED_KEY]) listener(parseMemory(changes[JUDGED_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(onChanged);
  return () => chrome.storage.onChanged.removeListener(onChanged);
}

/** Read before the popup renders, so what was judged earlier is part of the first verdict. */
export async function readAssistStart(): Promise<AssistStart> {
  const config = await readAssist();
  if (!config) return NO_ASSIST;
  const [allowed, memory] = await Promise.all([hostAllowed(config.provider), readMemory()]);
  return { config, allowed, memory };
}

export const isEnabled = ({ config, allowed }: Pick<AssistStart, "config" | "allowed">): boolean =>
  Boolean(config && allowed && config.consentVersion === CONSENT_VERSION);

/** Which setup a request or a "key not accepted" pause belongs to: a new key, model or consent is another one. */
export const setupIdOf = (config: AssistConfig | null): string => (config ? `${config.provider}:${config.model}:${config.consentedAt}` : "");
