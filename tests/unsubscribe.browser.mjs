// One-click unsubscribe from the production popup to a local stand-in for a sender's site. No live sender is contacted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";
import { serveHttps } from "./serveHttps.mjs";

const ME = "me@example.invalid";
const HOST = "list.example.com";

test("Unsubscribe sends the standard request once, after one confirmation, without host access or cookies", async (t) => {
  const requests = [];
  const port = await serveHttps(t, HOST, (request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; }).on("end", () => {
      requests.push({ method: request.method, url: request.url, headers: request.headers, body });
      response.writeHead(200, { "Set-Cookie": "id=1; Secure; SameSite=None" }).end("ok");
    });
  });
  const { context, worker } = await launchExtension(t, {
    hosts: [`${HOST}:443 127.0.0.1:${port}`],
    // The stand-in is on this machine, which Chrome guards separately; a real sender's site is public.
    args: ["--ignore-certificate-errors", "--disable-features=LocalNetworkAccessChecks"],
  });
  const now = Date.now();
  const message = (id, name, url) => ({
    id, accountId: ME, from: { name, email: "news@" + HOST }, subject: name + " sale", snippet: "Preview", receivedAt: now - Number(id),
    bulk: true, promotion: true, to: [ME], unsubscribe: url, oneClick: { kind: "post", url },
  });
  const messages = [message("1", "Shop", `https://${HOST}/u?id=7`), message("2", "Gone", "https://gone.example.com/u")];
  await worker.evaluate(async ({ me, list, at }) => {
    await chrome.storage.session.set({
      ["grant:" + me]: { token: "test", expires: at + 3_600_000 },
      ["lg:inbox:" + me]: { version: 3, updated: at, email: me, total: list.length, messages: list },
    });
    await chrome.storage.local.set({
      "lg:accounts": [{ id: me, email: me, label: "me", color: "blue", badge: false, notify: false }], "lg:settings": { interfaceLanguage: "en" },
    });
  }, { me: ME, list: messages, at: now });
  const page = await context.newPage();
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  const unsubscribe = popup.locator(".view-peek").getByRole("button", { name: "Unsubscribe", exact: true });
  const sheet = popup.getByRole("dialog");

  await popup.locator(".recent-mail").filter({ hasText: "Shop sale" }).click();
  await unsubscribe.click();
  await sheet.getByText(HOST).waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  assert.equal(requests.length, 0, "Nothing goes out before the user confirms");
  await unsubscribe.click();
  await sheet.getByRole("button", { name: "Unsubscribe", exact: true }).click();
  await popup.getByText("Unsubscribe request sent").waitFor();
  await popup.getByText("Unsubscribe sent", { exact: true }).waitFor();
  assert.equal(requests.length, 1);
  const [{ method, url, headers, body }] = requests;
  assert.deepEqual([method, url, body], ["POST", "/u?id=7", "List-Unsubscribe=One-Click"]);
  assert.match(headers["content-type"], /^application\/x-www-form-urlencoded/);
  assert.equal(headers.cookie, undefined);
  assert.equal(headers.referer, undefined);
  t.diagnostic("Origin sent: " + headers.origin);

  // A site that can't be reached: the sheet says so, and nothing claims success.
  await page.keyboard.press("j");
  await popup.getByText("Gone sale", { exact: true }).filter({ visible: true }).waitFor();
  await unsubscribe.click();
  await sheet.getByRole("button", { name: "Unsubscribe", exact: true }).click();
  await sheet.getByText("The unsubscribe request didn't get through").waitFor();
  assert.equal(await popup.getByText("Unsubscribe sent", { exact: true }).count(), 0);
  assert.equal(requests.length, 1);
});
