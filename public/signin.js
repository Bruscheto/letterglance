const button = document.querySelector("button");
const status = document.querySelector('[role="status"]');

button.addEventListener("click", async () => {
  button.disabled = true;
  status.textContent = "Requesting access from Chrome…";
  const timer = setTimeout(() => {
    status.textContent = "Chrome has not answered the sign-in request. Choose Check Gmail access to see whether Gmail is already authorized.";
  }, 12000);
  try {
    const { token } = await chrome.identity.getAuthToken({ interactive: true });
    if (!token) throw new Error("Chrome returned no authorization.");
    localStorage.removeItem("signinStartedAt");
    localStorage.removeItem("signinError");
    status.textContent = "Gmail is connected. Click the Letterglance icon in the toolbar to see your inbox. You can close this tab.";
    button.hidden = true;
  } catch (error) {
    localStorage.removeItem("signinStartedAt");
    localStorage.setItem("signinError", "Google sign-in didn't finish, so Letterglance can't see your mail yet. Choose an account to try again.");
    status.textContent = "Sign-in didn't finish: " + error.message + " Try again, and choose Allow when Google asks about Gmail.";
    button.disabled = false;
  } finally {
    clearTimeout(timer);
  }
});

const check = document.querySelector("#check");
const diagnostic = document.querySelector("#diagnostic");
check.addEventListener("click", async () => {
  check.disabled = true;
  diagnostic.textContent = "Checking existing authorization…";
  let timer;
  try {
    const { token } = await Promise.race([
      chrome.identity.getAuthToken({ interactive: false }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Chrome did not answer the silent authorization check within 10 seconds.")), 10000);
      }),
    ]);
    if (!token) throw new Error("Chrome returned no authorization.");
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=messagesTotal", {
      headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Gmail returned HTTP " + response.status + ".");
    diagnostic.textContent = "Gmail access verified. Reopen the toolbar inbox.";
  } catch (error) {
    diagnostic.textContent = "Access check: " + error.message;
  } finally {
    clearTimeout(timer);
    check.disabled = false;
  }
});
