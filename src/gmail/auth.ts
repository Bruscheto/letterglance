/**
 * Google sign-in through the account picker. The implicit flow returns one-hour tokens with no
 * refresh token; they live in chrome.storage.session, which Chrome clears on every extension reload or restart.
 * When a token is missing or expired we ask Google again with prompt=none: if that account is still signed in
 * to Google in this browser, a new token comes back without any window.
 */

import { LocalizedError, ReconnectError } from "../shared/errors.ts";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

const SILENT_TIMEOUT_MS = 10_000;
const EXPIRY_MARGIN_MS = 60_000;
const DEFAULT_LIFETIME_S = 3600;
const PROFILE_URL = "https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress";

export interface Grant {
  token: string;
  expires: number;
}

/** What Chrome reports when the hidden sign-in page didn't load, as opposed to Google asking for the user. */
const PAGE_NOT_LOADED = /could not be loaded/i;

const reconnectError = (): Error => new ReconnectError();
/** Google couldn't be reached, which says nothing about the sign-in. */
const unreachableError = (): Error => new LocalizedError("errors.gmailFailed");
const grantKey = (email: string): string => "grant:" + email;

/** The Web OAuth client accounts sign in with, written into the build by scripts/package-extension.mjs. */
export async function webClientId(): Promise<string | null> {
  const response = await fetch(chrome.runtime.getURL("account-picker.json"));
  if (!response.ok) return null;
  const { clientId } = (await response.json()) as { clientId?: string | null };
  return clientId || null;
}

interface AuthRequest {
  clientId: string;
  state: string;
  /** Pre-selects an account; with prompt "none" Google answers without UI or fails. */
  email?: string | null;
  prompt?: "none" | "select_account";
}

export function authUrl({ clientId, state, email, prompt }: AuthRequest): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: chrome.identity.getRedirectURL(),
    response_type: "token",
    scope: GMAIL_SCOPE,
    state,
    ...(email ? { login_hint: email } : {}),
    ...(prompt ? { prompt } : {}),
  }).toString();
  return url.href;
}

/** Validates Google's redirect and returns the grant, or null if it is not a Gmail grant for this request. */
export function parseAuthRedirect(redirectUrl: string, state: string): Grant | null {
  const redirect = new URL(redirectUrl);
  const params = new URLSearchParams(redirect.hash.slice(1));
  const token = params.get("access_token");
  const scopes = params.get("scope")?.split(" ") ?? [GMAIL_SCOPE];
  if (redirect.origin + redirect.pathname !== chrome.identity.getRedirectURL() || params.get("state") !== state) return null;
  if (!token || !scopes.includes(GMAIL_SCOPE)) return null;
  return { token, expires: Date.now() + Number(params.get("expires_in") || DEFAULT_LIFETIME_S) * 1000 };
}

export async function profileEmail(token: string): Promise<string | null> {
  const response = await fetch(PROFILE_URL, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(SILENT_TIMEOUT_MS) });
  if (!response.ok) return null;
  return ((await response.json()) as { emailAddress?: string }).emailAddress ?? null;
}

export function saveGrant(email: string, grant: Grant): Promise<void> {
  return chrome.storage.session.set({ [grantKey(email)]: grant });
}

export function forgetAccountToken(email: string): Promise<void> {
  return chrome.storage.session.remove(grantKey(email));
}

async function silentGrant(email: string): Promise<Grant> {
  const clientId = await webClientId().catch(() => null);
  if (!clientId) throw reconnectError();
  const state = crypto.randomUUID();
  let redirect: string | undefined;
  try {
    redirect = await chrome.identity.launchWebAuthFlow({
      url: authUrl({ clientId, state, email, prompt: "none" }),
      interactive: false,
      abortOnLoadForNonInteractive: false,
      timeoutMsForNonInteractive: SILENT_TIMEOUT_MS,
    });
  } catch (error) {
    if (navigator.onLine === false || PAGE_NOT_LOADED.test((error as Error | undefined)?.message ?? "")) throw unreachableError();
    throw reconnectError(); // Google needs the user: signed out, access revoked, or a different session.
  }
  const grant = redirect ? parseAuthRedirect(redirect, state) : null;
  if (!grant) throw reconnectError();
  // Never let a token for one Google account stand in for another.
  const actual = await profileEmail(grant.token).catch(() => {
    throw unreachableError();
  });
  if (!actual || actual.toLowerCase() !== email.toLowerCase()) throw reconnectError();
  await saveGrant(email, grant);
  return grant;
}

const pending = new Map<string, Promise<Grant>>();

async function savedGrant(email: string): Promise<Grant | undefined> {
  const key = grantKey(email);
  const grant = (await chrome.storage.session.get(key))[key] as Grant | undefined;
  return grant && Date.now() < grant.expires - EXPIRY_MARGIN_MS ? grant : undefined;
}

/** Whether the account can be used without asking Google. */
export const hasGrant = async (email: string): Promise<boolean> => Boolean(await savedGrant(email));

/** A usable token for an account, renewed silently when needed. */
export async function accountToken(email: string): Promise<Grant> {
  const grant = await savedGrant(email);
  if (grant) return grant;
  let request = pending.get(email);
  if (!request) {
    request = silentGrant(email).finally(() => pending.delete(email));
    pending.set(email, request);
  }
  return request;
}
