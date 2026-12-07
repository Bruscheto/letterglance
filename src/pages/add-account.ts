/** Adds (or reconnects) a Gmail account other than the Chrome profile account. */
import { authUrl, parseAuthRedirect, profileEmail, saveGrant, webClientId } from "../gmail/auth.ts";
import { updateShared, withAddedAccount } from "../shared/store.ts";

const status = document.querySelector<HTMLElement>('[role="status"]')!;
const button = document.querySelector<HTMLButtonElement>("button")!;
// Reconnecting a known account passes ?email= so Google can skip the account chooser.
const hint = new URLSearchParams(location.search).get("email");

const finishSignin = (error: string | null) => updateShared("signin", (s) => ({ ...s, startedAt: 0, error }));

async function chooseAccount(): Promise<void> {
  button.disabled = true;
  const clientId = await webClientId().catch(() => null);
  if (!clientId) {
    status.textContent = "The account picker has not been configured for this build.";
    button.hidden = true;
    return;
  }
  const state = crypto.randomUUID();
  try {
    const redirect = await chrome.identity.launchWebAuthFlow({
      url: authUrl({ clientId, state, email: hint, prompt: hint ? undefined : "select_account" }),
      interactive: true,
    });
    const grant = redirect ? parseAuthRedirect(redirect, state) : null;
    if (!grant) throw new Error("Gmail access was not granted.");
    const email = await profileEmail(grant.token);
    if (!email) throw new Error("Could not verify this Gmail account.");
    await saveGrant(email, grant);
    await updateShared("accounts", (accounts) => withAddedAccount(accounts, email));
    await finishSignin(null);
    status.textContent = `${email} is connected. Click the Letterglance icon in the toolbar to see its mail. You can close this tab.`;
    button.hidden = true;
  } catch (error) {
    await finishSignin("Google sign-in didn't finish, so that account isn't connected. Choose an account to try again.");
    status.textContent = `${error instanceof Error ? error.message : String(error)} Try again, and choose Allow when Google asks about Gmail.`;
  } finally {
    button.disabled = false;
  }
}

button.addEventListener("click", chooseAccount);
chooseAccount();
