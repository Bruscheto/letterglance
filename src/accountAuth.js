/**
 * Tokens for added (non-Chrome-profile) accounts. Google's implicit flow gives one-hour tokens with no refresh
 * token, and they live in chrome.storage.session, which Chrome clears on every extension reload or restart.
 * When a token is missing or expired we ask Google again with prompt=none: if that account is still signed in
 * to Google in this browser, a new token comes back without any window.
 */

const SCOPE = "https://www.googleapis.com/auth/gmail.modify";
const SILENT_TIMEOUT_MS = 10_000;
const EXPIRY_MARGIN_MS = 60_000;
const PROFILE_URL = "https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress";

export const RECONNECT_MESSAGE = "Reconnect this account to refresh its inbox.";
const reconnectError = () => new Error(RECONNECT_MESSAGE);
const grantKey = (email) => "grant:" + email;

async function webClientId() {
  const response = await fetch(chrome.runtime.getURL("account-picker.json"));
  if (!response.ok) return null;
  return (await response.json()).clientId || null;
}

async function profileEmail(token) {
  const response = await fetch(PROFILE_URL, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(SILENT_TIMEOUT_MS) });
  if (!response.ok) return null;
  return (await response.json()).emailAddress || null;
}

async function silentGrant(email) {
  const clientId = await webClientId().catch(() => null);
  if (!clientId) throw reconnectError();
  const state = crypto.randomUUID();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: chrome.identity.getRedirectURL(), response_type: "token",
    scope: SCOPE, prompt: "none", login_hint: email, state,
  });
  let redirect;
  try {
    redirect = new URL(await chrome.identity.launchWebAuthFlow({
      url: url.href, interactive: false, abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: SILENT_TIMEOUT_MS,
    }));
  } catch {
    throw reconnectError(); // Google needs the user: signed out, consent revoked, or a different session.
  }
  const params = new URLSearchParams(redirect.hash.slice(1));
  const token = params.get("access_token");
  if (params.get("state") !== state || !token) throw reconnectError();
  // Never let a token for one Google account stand in for another.
  const actual = await profileEmail(token).catch(() => null);
  if (!actual || actual.toLowerCase() !== email.toLowerCase()) throw reconnectError();
  const grant = { token, expires: Date.now() + Number(params.get("expires_in") || 3600) * 1000 };
  await chrome.storage.session.set({ [grantKey(email)]: grant });
  return grant;
}

const pending = new Map();

/** A usable token for an added account, renewing it silently when needed. */
export async function accountToken(email) {
  const key = grantKey(email);
  const grant = (await chrome.storage.session.get(key))[key];
  if (grant && Date.now() < grant.expires - EXPIRY_MARGIN_MS) return grant;
  if (!pending.has(email)) pending.set(email, silentGrant(email).finally(() => pending.delete(email)));
  return pending.get(email);
}

export function forgetAccountToken(email) {
  return chrome.storage.session.remove(grantKey(email));
}
