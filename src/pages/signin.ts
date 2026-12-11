/** Connects the Google account signed in to Chrome. Opened from the popup's "Use the account signed in to Chrome". */
import { profileEmail } from "../gmail/auth.ts";
import { withDeadline } from "../gmail/client.ts";
import { updateShared, withChromeAccount } from "../shared/store.ts";
import { LocalizedError, describeError } from "../shared/errors.ts";
import { ENGLISH } from "../i18n/index.ts";
import { localizePage } from "./localize.ts";

const STALL_MS = 12_000;
const CHECK_TIMEOUT_MS = 10_000;

const status = document.querySelector<HTMLElement>('[role="status"]')!;
const connect = document.querySelector<HTMLButtonElement>("button")!;
const check = document.querySelector<HTMLButtonElement>("#check")!;
const diagnostic = document.querySelector<HTMLElement>("#diagnostic")!;

let i18n = ENGLISH;
localizePage("login.title").then((chosen) => {
  i18n = chosen;
}).catch((error: unknown) => console.warn("Letterglance could not read the interface language", error));
const message = (error: unknown): string => describeError(error, i18n);

connect.addEventListener("click", async () => {
  connect.disabled = true;
  const { t } = i18n;
  status.textContent = t("pages.requesting");
  const stall = setTimeout(() => {
    status.textContent = t("pages.stalled");
  }, STALL_MS);
  try {
    const { token } = await chrome.identity.getAuthToken({ interactive: true });
    if (!token) throw new LocalizedError("errors.noAuthorization");
    const email = await profileEmail(token);
    if (!email) throw new LocalizedError("errors.notVerified");
    await updateShared("accounts", (accounts) => withChromeAccount(accounts, email));
    await updateShared("signin", (s) => ({ ...s, startedAt: 0, error: null }));
    status.textContent = t("pages.connected");
    connect.hidden = true;
  } catch (error) {
    await updateShared("signin", (s) => ({
      ...s, startedAt: 0, error: t("pages.signinFailedShared"),
    }));
    status.textContent = t("pages.signinFailed", { reason: message(error) });
    connect.disabled = false;
  } finally {
    clearTimeout(stall);
  }
});

check.addEventListener("click", async () => {
  check.disabled = true;
  const { t } = i18n;
  diagnostic.textContent = t("pages.checking");
  try {
    const { token } = await withDeadline(chrome.identity.getAuthToken({ interactive: false }), CHECK_TIMEOUT_MS, "errors.silentCheckSlow");
    if (!token) throw new LocalizedError("errors.noAuthorization");
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=messagesTotal", {
      headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (!response.ok) throw new LocalizedError("errors.gmailHttp", { status: response.status });
    diagnostic.textContent = t("pages.verified");
  } catch (error) {
    diagnostic.textContent = t("pages.checkFailed", { reason: message(error) });
  } finally {
    check.disabled = false;
  }
});
