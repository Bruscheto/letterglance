/** Adds (or reconnects) a Gmail account other than the Chrome profile account. */
import { authUrl, parseAuthRedirect, profileEmail, saveGrant, webClientId } from "../gmail/auth.ts";
import { updateShared, withAddedAccount } from "../shared/store.ts";
import { LocalizedError, describeError } from "../shared/errors.ts";
import { localizePage } from "./localize.ts";
import type { I18n } from "../i18n/index.ts";

const status = document.querySelector<HTMLElement>('[role="status"]')!;
const button = document.querySelector<HTMLButtonElement>("button")!;
// Reconnecting a known account passes ?email= so Google can skip the account chooser.
const hint = new URLSearchParams(location.search).get("email");

const finishSignin = (error: string | null) => updateShared("signin", (s) => ({ ...s, startedAt: 0, error }));

async function chooseAccount(i18n: I18n): Promise<void> {
  const { t } = i18n;
  button.disabled = true;
  const clientId = await webClientId().catch(() => null);
  if (!clientId) {
    status.textContent = t("pages.pickerMissing");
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
    if (!grant) throw new LocalizedError("errors.notGranted");
    const email = await profileEmail(grant.token);
    if (!email) throw new LocalizedError("errors.notVerified");
    await saveGrant(email, grant);
    await updateShared("accounts", (accounts) => withAddedAccount(accounts, email));
    await finishSignin(null);
    status.textContent = t("pages.added", { email });
    button.hidden = true;
  } catch (error) {
    await finishSignin(t("pages.addFailedShared"));
    status.textContent = t("pages.addFailed", { reason: describeError(error, i18n) });
  } finally {
    button.disabled = false;
  }
}

localizePage("pages.addTitle").then((i18n) => {
  button.addEventListener("click", () => chooseAccount(i18n));
  return chooseAccount(i18n);
}).catch((error: unknown) => console.warn("Letterglance could not open the account picker", error));
