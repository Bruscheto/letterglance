// Stars and unsent replies across popup openings, in the production popup and worker against a stand-in for Gmail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";
import { serveHttps } from "./serveHttps.mjs";

const HOST = "gmail.googleapis.com";
const ME = "me@example.invalid";

test("a star set here or in Gmail is still there when the popup opens again, and a reply Chrome closed on is mentioned", async (t) => {
  const labels = { 1: ["INBOX", "UNREAD"], 2: ["INBOX", "UNREAD"], 3: ["INBOX", "UNREAD"] };
  const answer = (url, body) => {
    const path = url.pathname.split("/users/me/")[1];
    const [, id, change] = path.match(/^messages\/(\d)(\/modify)?$/) ?? [];
    if (change) {
      const { addLabelIds = [], removeLabelIds = [] } = JSON.parse(body);
      labels[id] = [...labels[id].filter((l) => !removeLabelIds.includes(l)), ...addLabelIds];
      return {};
    }
    if (id) {
      return { id, threadId: id, internalDate: String(Date.now() - Number(id) * 60_000), snippet: "Preview", labelIds: labels[id],
        payload: { headers: [{ name: "From", value: "Dana <dana@example.invalid>" }, { name: "To", value: ME }, { name: "Subject", value: "Mail " + id }] } };
    }
    if (path === "labels/INBOX") return { messagesUnread: 3, messagesTotal: 3 };
    if (path !== "messages" || url.searchParams.get("q")) return {};
    const wanted = url.searchParams.getAll("labelIds");
    return { messages: Object.keys(labels).filter((key) => wanted.every((l) => labels[key].includes(l))).map((key) => ({ id: key, threadId: key })) };
  };
  const port = await serveHttps(t, HOST, (request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; }).on("end", () => {
      response.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" })
        .end(JSON.stringify(answer(new URL(request.url, "https://" + HOST), body)));
    });
  });
  const { context, worker } = await launchExtension(t, {
    hosts: [`${HOST}:443 127.0.0.1:${port}`],
    args: ["--ignore-certificate-errors", "--disable-features=LocalNetworkAccessChecks"],
  });
  await worker.evaluate(async (me) => {
    await chrome.storage.session.set({ ["grant:" + me]: { token: "test", expires: Date.now() + 3_600_000 } });
    await chrome.storage.local.set({
      "lg:accounts": [{ id: me, email: me, label: "Home", color: "blue", badge: false, notify: false }],
      "lg:settings": { interfaceLanguage: "en", seenHint: true },
    });
  }, ME);
  const open = async () => {
    const page = await context.newPage();
    await page.goto(new URL("/index.html", worker.url()).href);
    const popup = page.locator("#root .lg");
    await popup.locator(".others-row").waitFor();
    return { page, popup };
  };
  const kept = () => worker.evaluate(async (key) => (await chrome.storage.session.get(key))[key].messages.filter((m) => m.starred).map((m) => m.id).sort(), "lg:inbox:" + ME);
  const settle = async (check, what) => {
    for (let i = 0; i < 100 && !(await check()); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(await check(), what);
  };

  // Open Starred first, so an out-of-date copy of that list is kept as well.
  let { page, popup } = await open();
  await page.keyboard.press("v");
  await page.keyboard.press("v");
  await popup.getByText("No starred mail", { exact: true }).waitFor();
  await page.keyboard.press("v");
  await popup.locator(".others-row").click();
  await popup.getByText("Mail 1", { exact: true }).hover();
  await page.keyboard.press("Shift+*");
  await settle(() => labels[1].includes("STARRED"), "starred in Gmail");
  labels[2].push("STARRED");
  await settle(async () => (await kept()).includes("1"), "the worker's copy has the star");
  await page.close();

  await worker.evaluate(() => chrome.storage.local.set({ "lg:unsent:x": { accountId: "me@example.invalid" } }));
  ({ page, popup } = await open());
  const note = popup.getByRole("alert");
  await note.getByText("A reply from Home may not have been sent: Chrome closed first. Check your drafts.").waitFor();
  assert.match(await note.getByRole("link", { name: "Open Drafts" }).getAttribute("href"), /authuser=me%40example\.invalid#drafts$/);
  await note.getByRole("button", { name: "Dismiss" }).click();
  await note.waitFor({ state: "detached" });
  await settle(async () => !(await worker.evaluate(() => chrome.storage.local.get("lg:unsent:x")))["lg:unsent:x"], "dismissed for good");

  await page.keyboard.press("v");
  await page.keyboard.press("v");
  await popup.getByText("Mail 2", { exact: true }).waitFor();
  assert.equal(await popup.getByText("Mail 1", { exact: true }).count(), 1);
  assert.equal(await popup.getByText("Mail 3", { exact: true }).count(), 0);

  // Checking for new mail takes one click in the header.
  await page.keyboard.press("v");
  labels[4] = ["INBOX", "UNREAD"];
  await popup.locator(".head-actions").getByRole("button", { name: "Check for new mail" }).click();
  await popup.locator(".others-row").click();
  await popup.getByText("Mail 4", { exact: true }).waitFor();
});
