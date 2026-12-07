/** Connects the Google account signed in to Chrome. Opened from the popup's "Use the account signed in to Chrome". */
import { withDeadline } from "../gmail/client.ts";
import { updateShared } from "../shared/store.ts";

const STALL_MS = 12_000;
const CHECK_TIMEOUT_MS = 10_000;

const status = document.querySelector<HTMLElement>('[role="status"]')!;
const connect = document.querySelector<HTMLButtonElement>("button")!;
const check = document.querySelector<HTMLButtonElement>("#check")!;
const diagnostic = document.querySelector<HTMLElement>("#diagnostic")!;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

connect.addEventListener("click", async () => {
  connect.disabled = true;
  status.textContent = "Requesting access from Chrome…";
  const stall = setTimeout(() => {
    status.textContent = "Chrome has not answered the sign-in request. Choose Check Gmail access to see whether Gmail is already authorized.";
  }, STALL_MS);
  try {
    const { token } = await chrome.identity.getAuthToken({ interactive: true });
    if (!token) throw new Error("Chrome returned no authorization.");
    await updateShared("signin", (s) => ({ ...s, startedAt: 0, error: null }));
    status.textContent = "Gmail is connected. Click the Letterglance icon in the toolbar to see your inbox. You can close this tab.";
    connect.hidden = true;
  } catch (error) {
    await updateShared("signin", (s) => ({
      ...s, startedAt: 0, error: "Google sign-in didn't finish, so Letterglance can't see your mail yet. Choose an account to try again.",
    }));
    status.textContent = `Sign-in didn't finish: ${message(error)} Try again, and choose Allow when Google asks about Gmail.`;
    connect.disabled = false;
  } finally {
    clearTimeout(stall);
  }
});

check.addEventListener("click", async () => {
  check.disabled = true;
  diagnostic.textContent = "Checking existing authorization…";
  try {
    const { token } = await withDeadline(chrome.identity.getAuthToken({ interactive: false }), CHECK_TIMEOUT_MS,
      "Chrome did not answer the silent authorization check within 10 seconds.");
    if (!token) throw new Error("Chrome returned no authorization.");
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=messagesTotal", {
      headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Gmail returned HTTP ${response.status}.`);
    diagnostic.textContent = "Gmail access verified. Reopen the toolbar inbox.";
  } catch (error) {
    diagnostic.textContent = "Access check: " + message(error);
  } finally {
    check.disabled = false;
  }
});
