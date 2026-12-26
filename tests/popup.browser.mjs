// Run against an isolated copy of the production popup. No personal profile, OAuth client or live mail.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { knownKey } from "../src/shared/messageKey.ts";

const accounts = ["home", "work"].map((name, i) => ({
  id: name + "@example.invalid", email: name + "@example.invalid", label: name,
  color: i ? "green" : "blue", badge: false, notify: false,
}));

function fixture() {
  const bodies = {};
  const session = {};
  const updated = Date.now();
  for (const { id: accountId, label } of accounts) {
    const messages = Array.from({ length: 5 }, (_, i) => {
      const id = String(i + 1);
      bodies[knownKey(accountId, id)] = { paragraphs: [label + " body " + id], attachments: [] };
      return {
        id, accountId, from: { name: "Example", email: "sender@example.invalid" },
        subject: label + " mail " + id, snippet: "Preview", receivedAt: updated - i * 60000,
        important: true, to: [accountId],
      };
    });
    session["grant:" + accountId] = { token: "test", expires: updated + 3600000 };
    session["lg:inbox:" + accountId] = { version: 3, updated, email: accountId, total: messages.length, messages };
  }
  session["lg:spam:" + accounts[1].id] = { at: updated, checked: ["s1"], matches: [{
    id: "s1", threadId: "s1", accountId: accounts[1].id, from: { name: "Example Club", email: "club@example.invalid" },
    subject: "Interview on Tuesday?", receivedAt: updated, reason: "interview", trust: "unconfirmed",
  }] };
  session["lg:bodies"] = { version: 3, bodies };
  session["lg:starred"] = { version: 3, updated, messages: accounts.map((a) => session["lg:inbox:" + a.id].messages[0]) };
  return { session, local: { "lg:accounts": accounts, "lg:settings": { interfaceLanguage: "en" } } };
}

test("popup startup, account isolation and menu interactions", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "letterglance-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await cp(new URL("../dist/client/", import.meta.url), folder, { recursive: true });
  await writeFile(join(folder, "account-picker.json"), JSON.stringify({ clientId: "1234-test.apps.googleusercontent.com" }));
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, offline: true,
    // Playwright's offline mode doesn't cover the extension's worker, so no host resolves either.
    args: ["--disable-extensions-except=" + folder, "--load-extension=" + folder, "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  try {
    context.setDefaultTimeout(8000);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const url = new URL("/index.html", worker.url()).href;
    await worker.evaluate(async ({ local, session }) => {
      await chrome.storage.session.set(session);
      await chrome.storage.local.set(local);
    }, fixture());
    await context.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector("#root .lg")) return;
        performance.mark("popup-mounted");
        observer.disconnect();
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    const errors = [];
    const open = async () => {
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url);
      await page.locator("#root .row-main").nth(9).waitFor();
      const ms = await page.evaluate(() => performance.getEntriesByName("popup-mounted")[0].startTime);
      return { page, ms };
    };
    const first = await open();
    await first.page.waitForFunction(async () => Boolean((await chrome.storage.session.get("lg:paint"))["lg:paint"]));
    await first.page.close();
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const { page, ms } = await open();
      samples.push(ms);
      await page.close();
    }
    const median = samples.sort((a, b) => a - b)[2];
    t.diagnostic(`Mount with 10 cached messages: first ${first.ms.toFixed(1)} ms, repeat median ${median.toFixed(1)} ms`);
    const { page } = await open();
    const popup = page.locator("#root .lg");
    for (const { label } of accounts) {
      await popup.getByText(label + " mail 1", { exact: true }).click();
      await popup.getByText(label + " body 1", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
    }
    const row = popup.locator(".row").filter({ hasText: "work mail 1" });
    await row.hover();
    const snooze = row.getByRole("button", { name: "Snooze" });
    await snooze.click();
    await popup.getByRole("menu").waitFor();
    await snooze.click();
    await popup.getByRole("menu").waitFor({ state: "detached" });
    // Mail the worker finds while the popup is open joins the list by itself.
    await worker.evaluate(async (key) => {
      const inbox = (await chrome.storage.session.get(key))[key];
      const [latest] = inbox.messages;
      const arrival = { ...latest, id: "6", subject: "home mail 6", receivedAt: latest.receivedAt + 1000 };
      await chrome.storage.session.set({ [key]: { ...inbox, updated: Date.now(), total: inbox.total + 1, messages: [arrival, ...inbox.messages] } });
    }, "lg:inbox:" + accounts[0].id);
    await popup.locator(".row.is-fresh").filter({ hasText: "home mail 6" }).waitFor();
    // Mail in spam: folded, explained, and back on the list when Gmail can't move it.
    const spamRow = popup.getByRole("button", { name: "1 in spam may be for you" });
    await spamRow.click();
    const spam = popup.locator(".spam-match");
    for (const text of ["club@example.invalid", "You haven't written to this sender before", "Gmail couldn't confirm the sender"]) {
      await spam.getByText(text, { exact: true }).waitFor();
    }
    await spam.getByRole("button", { name: "Not spam" }).click();
    await popup.locator(".banner-error").waitFor();
    await spam.waitFor();
    await popup.getByRole("button", { name: "Settings" }).click();
    const lastCheck = popup.locator(".background-check .setting-detail");
    const checkedAt = (times) => worker.evaluate((value) => chrome.storage.session.set({ "lg:checkedAt": value }), times);
    const now = Date.now();
    await checkedAt({ [accounts[0].id]: now, [accounts[1].id]: now - 3 * 3600000 });
    await lastCheck.filter({ hasText: /^work: Checked 3/ }).waitFor();
    await checkedAt({ [accounts[0].id]: now, [accounts[1].id]: now });
    await lastCheck.filter({ hasText: /^Checked/ }).waitFor();
    await popup.locator(".account-more button").last().click();
    await popup.locator(".language-trigger").click();
    assert.equal(await popup.getByRole("menu").count(), 1);
    await page.keyboard.press("Escape");
    await popup.locator(".account-more button").last().click();
    await popup.locator(".menu-danger").click();
    await popup.locator(".confirm .danger-btn").click();
    await page.waitForFunction(async (id) => {
      const data = await chrome.storage.session.get(null);
      return !data["lg:inbox:" + id] && !data["lg:spam:" + id] && data["lg:starred"].messages.length === 1 &&
        Object.keys(data["lg:bodies"].bodies).length === 5;
    }, accounts[1].id);
    const retained = await page.evaluate(async () => (await chrome.storage.session.get("lg:bodies"))["lg:bodies"].bodies);
    assert.deepEqual(Object.keys(retained).sort(), [1, 2, 3, 4, 5].map((id) => knownKey(accounts[0].id, String(id))));
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
