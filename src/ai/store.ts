/**
 * The Assist record: provider, model, the user's API key and their consent. Kept in chrome.storage.local under
 * its own key so settings reads and migrations never carry it, and never in storage.sync or localStorage.
 * The API key is stored encrypted (see vault.ts); only this module sees it in the clear.
 */
import { isSealed, open, seal, vaultKey } from "./vault.ts";
import type { SealedText } from "./vault.ts";
import type { AssistConfig, AssistProvider } from "./types.ts";

export const ASSIST_KEY = "lg:assist";

const PROVIDERS: readonly AssistProvider[] = ["openai", "anthropic"];

/** What is written to disk: the key only as ciphertext. */
export interface StoredAssist extends Omit<AssistConfig, "apiKey"> {
  sealedKey: SealedText;
}

/** Narrows a stored value; anything malformed reads as "not set up". */
export function parseStored(value: unknown): StoredAssist | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const valid = PROVIDERS.includes(v.provider as AssistProvider)
    && typeof v.model === "string" && v.model.length > 0
    && isSealed(v.sealedKey)
    && typeof v.consentVersion === "number"
    && typeof v.consentedAt === "number";
  if (!valid) return null;
  return {
    provider: v.provider as AssistProvider,
    model: v.model as string,
    sealedKey: v.sealedKey as SealedText,
    consentVersion: v.consentVersion as number,
    consentedAt: v.consentedAt as number,
    // Its predecessor, "explain", was consent to send far less, so it doesn't carry over.
    ...(v.judge === true ? { judge: true } : {}),
  };
}

export async function toStored(config: AssistConfig, key: CryptoKey): Promise<StoredAssist> {
  const { apiKey, ...rest } = config;
  return { ...rest, sealedKey: await seal(key, apiKey) };
}

export async function fromStored(stored: StoredAssist, key: CryptoKey): Promise<AssistConfig> {
  const { sealedKey, ...rest } = stored;
  return { ...rest, apiKey: await open(key, sealedKey) };
}

/** A record that can no longer be decrypted (the vault was cleared) is removed, so Settings offers setup again. */
export async function readAssist(): Promise<AssistConfig | null> {
  const data = await chrome.storage.local.get(ASSIST_KEY);
  const stored = parseStored(data[ASSIST_KEY]);
  if (!stored) return null;
  try {
    return await fromStored(stored, await vaultKey());
  } catch (error) {
    console.warn("Letterglance could not decrypt the Assist key and removed it", error);
    await clearAssist();
    return null;
  }
}

export async function saveAssist(config: AssistConfig): Promise<void> {
  await chrome.storage.local.set({ [ASSIST_KEY]: await toStored(config, await vaultKey()) });
}

export function clearAssist(): Promise<void> {
  return chrome.storage.local.remove(ASSIST_KEY);
}

/** "Key ending in 3f9a", never the key itself. */
export const keyHint = (apiKey: string): string => apiKey.slice(-4);
