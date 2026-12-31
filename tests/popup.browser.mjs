// Run against an isolated copy of the production popup. No personal profile, OAuth client or live mail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { knownKey } from "../src/shared/messageKey.ts";
import { launchExtension } from "./launchExtension.mjs";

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

const WAIT_MS = 8000;

/** Polls an async condition in the page. page.waitForFunction doesn't await one: it takes the promise as a yes. */
async function waitUntil(page, condition, arg) {
  const deadline = Date.now() + WAIT_MS;
  while (!(await page.evaluate(condition, arg))) {
    assert.ok(Date.now() < deadline, "Timed out waiting for " + condition);
    await page.waitForTimeout(50);
  }
}

async function load(worker, { local, session }) {
  await worker.evaluate(async (data) => {
    await chrome.storage.session.set(data.session);
    await chrome.storage.local.set(data.local);
  }, { local, session });
}

test("popup startup, account isolation and menu interactions", async (t) => {
  const { context, worker } = await launchExtension(t, { offline: true });
  const url = new URL("/index.html", worker.url()).href;
  await load(worker, fixture());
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
  await waitUntil(first.page, async () => Boolean((await chrome.storage.session.get("lg:paint"))["lg:paint"]));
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
  await waitUntil(page, async (id) => {
    const data = await chrome.storage.session.get(null);
    return !data["lg:inbox:" + id] && !data["lg:spam:" + id] && data["lg:starred"].messages.length === 1 &&
      Object.keys(data["lg:bodies"].bodies).length === 5;
  }, accounts[1].id);
  const retained = await page.evaluate(async () => (await chrome.storage.session.get("lg:bodies"))["lg:bodies"].bodies);
  assert.deepEqual(Object.keys(retained).sort(), [1, 2, 3, 4, 5].map((id) => knownKey(accounts[0].id, String(id))));
  assert.deepEqual(errors, []);
});

test("the snooze menu stays in the list and clear of its button", async (t) => {
  const { context, worker } = await launchExtension(t, { offline: true });
  const data = fixture();
  await load(worker, data);
  const page = await context.newPage();
  await page.goto(new URL("/index.html", worker.url()).href);
  const button = page.locator("#root .row").nth(4).locator(".row-actions > [aria-expanded]");
  await button.waitFor({ state: "attached" });
  const directions = new Set();
  for (const interfaceLanguage of ["en", "zh-Hans"]) {
    for (const [size, zoom] of [["small", 1], ["xlarge", 1.35]]) {
      const settings = { ...data.local["lg:settings"], interfaceLanguage, size };
      await worker.evaluate((value) => chrome.storage.local.set({ "lg:settings": value }), settings);
      await page.locator(`#root .lg[style*="zoom: ${zoom};"]`).waitFor();
      await page.locator(`#root .lg:lang(${interfaceLanguage})`).waitFor();
      // From the top of the list to its last visible pixels, including where the largest size has no room on either side.
      for (const place of [0, 0.25, 0.5, 0.75, 1]) {
        const at = `${interfaceLanguage}, ${size}, ${place} of the way down`;
        const spots = await button.evaluate(async (element, share) => {
          const row = element.closest(".row");
          const list = row.closest(".scroll");
          const rect = (target) => target.getBoundingClientRect().toJSON();
          const space = rect(list).height - rect(element).height;
          list.scrollTop += (rect(element).top - rect(list).top - space * share) / (rect(row).height / row.offsetHeight);
          element.click();
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const menu = row.querySelector(".menu");
          return { button: rect(element), menu: rect(menu), list: rect(list), up: menu.classList.contains("menu-up") };
        }, place);
        directions.add(spots.up);
        assert.ok(spots.menu.top >= spots.list.top && spots.menu.bottom <= spots.list.bottom, "outside the list: " + at);
        assert.ok(spots.menu.bottom <= spots.button.top || spots.menu.top >= spots.button.bottom, "over its button: " + at);
        await page.mouse.click(spots.button.x + spots.button.width / 2, spots.button.y + spots.button.height / 2);
        await page.locator("#root .menu").waitFor({ state: "detached" });
      }
    }
  }
  assert.deepEqual([...directions].sort(), [false, true], "both directions were tried");
});
