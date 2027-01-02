// The small window the any-app shortcut opens. Playwright can't press a system-wide shortcut, so the tests raise Chrome's command event.
import assert from "node:assert/strict";
import { test } from "node:test";
import { knownKey } from "../src/shared/messageKey.ts";
import { launchExtension } from "./launchExtension.mjs";

const ME = "me@example.invalid";

async function start(t) {
  const { context, worker } = await launchExtension(t, { offline: true, viewport: null });
  const now = Date.now();
  const message = { id: "1", threadId: "1", accountId: ME, from: { name: "Priya", email: "priya@example.invalid" },
    subject: "Lunch?", snippet: "Are you free", receivedAt: now, important: true, to: [ME] };
  await worker.evaluate(async ({ session, local }) => {
    await chrome.storage.session.set(session);
    await chrome.storage.local.set(local);
  }, {
    session: { ["grant:" + ME]: { token: "test", expires: now + 3_600_000 },
      ["lg:inbox:" + ME]: { version: 3, updated: now, email: ME, total: 1, messages: [message] },
      "lg:bodies": { version: 3, bodies: { [knownKey(ME, "1")]: { paragraphs: ["Are you free at noon?"], attachments: [] } } } },
    local: { "lg:accounts": [{ id: ME, email: ME, label: "home", color: "blue", badge: false, notify: false }], "lg:settings": { interfaceLanguage: "en" } },
  });
  const press = () => worker.evaluate(() => chrome.commands.onCommand.dispatch("open-anywhere"));
  const open = async () => {
    const opened = context.waitForEvent("page");
    await press();
    const page = await opened;
    await page.locator("#root .row-main").first().waitFor();
    return page;
  };
  const windows = () => context.pages().filter((page) => page.url().endsWith("index.html?window"));
  return { context, worker, press, open, windows };
}

/** Headless Chromium doesn't move focus between windows, so leaving is the event the page would get. */
const leave = (page) => page.evaluate(() => { window.dispatchEvent(new Event("blur")); }).catch(() => {});

test("the shortcut is global and needs no permission of its own", async (t) => {
  const { worker } = await start(t);
  const { commands, permissions } = await worker.evaluate(() => chrome.runtime.getManifest());
  assert.equal(commands["open-anywhere"].global, true);
  assert.ok(!permissions.includes("tabs") && !permissions.includes("system.display"));
});

test("opens one window that fits the popup, and closes on the same keys", async (t) => {
  const { press, open, windows, worker } = await start(t);
  const page = await open();
  const fits = () => page.waitForFunction(() => {
    const { width, height } = document.querySelector("#root .lg").getBoundingClientRect();
    return Math.abs(innerWidth - width) <= 1 && Math.abs(innerHeight - height) <= 1;
  });
  await fits();
  const before = await page.evaluate(() => innerWidth);
  await page.keyboard.press("+");
  await page.waitForFunction((width) => innerWidth > width, before);
  await fits();
  const [info] = await worker.evaluate(() => chrome.windows.getAll({ windowTypes: ["popup"] }));
  assert.equal(info.type, "popup");
  assert.ok(info.focused);
  const closed = page.waitForEvent("close");
  await press();
  await closed;
  assert.equal(windows().length, 0);
  await open();
  assert.equal(windows().length, 1);
});

test("quick presses never open a second window", async (t) => {
  const { context, worker, windows } = await start(t);
  const opened = context.waitForEvent("page");
  await worker.evaluate(() => { for (let i = 0; i < 2; i++) chrome.commands.onCommand.dispatch("open-anywhere"); });
  await opened;
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.ok(windows().length <= 1);
});

test("Escape goes back first, then closes", async (t) => {
  const { open } = await start(t);
  const page = await open();
  await page.locator("#root .row-main").first().click();
  await page.getByText("Read in full").click();
  await page.locator(".view-peek").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".view-peek").waitFor({ state: "detached" });
  const closed = page.waitForEvent("close");
  await page.keyboard.press("Escape").catch(() => {});
  await closed;
});

test("closes when the user leaves, but keeps an unsent reply and Settings", async (t) => {
  const { open, press } = await start(t);
  const page = await open();
  await page.locator('[aria-label^="Settings"]').first().click();
  await page.locator(".view-settings").waitFor();
  await page.getByText("Open from any app").waitFor();
  assert.match(await page.locator(".settings").innerText(), /Ctrl\+Shift\+0/);
  await leave(page);
  await page.keyboard.press("Escape");
  await page.locator("#root .row-main").first().click();
  await page.getByText("Read in full").click();
  await page.keyboard.press("Shift+R");
  const reply = page.locator(".view-peek textarea");
  await reply.fill("Yes, noon works");
  await leave(page);
  await press();
  await page.waitForTimeout(300);
  assert.equal(await reply.inputValue(), "Yes, noon works");
  // Back to the message, back to the inbox, and no further.
  await reply.press("Escape");
  await page.keyboard.press("Escape");
  await page.locator(".view-peek").waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await page.getByText("Read in full").click();
  await page.keyboard.press("Shift+R");
  assert.equal(await reply.inputValue(), "Yes, noon works");
  await reply.fill("");
  const closed = page.waitForEvent("close");
  await leave(page);
  await closed;
});

test("the inbox introduces the shortcut once, with the steps to change it", async (t) => {
  const { context, worker, open } = await start(t);
  const page = await open();
  const hint = page.locator(".hint", { hasText: "in any app" });
  await hint.getByText("Ctrl+Shift+0").waitFor();
  await hint.getByRole("button", { name: "Set up" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText("find “Open Letterglance from any app”").waitFor();
  const opened = context.waitForEvent("page");
  await sheet.getByRole("button", { name: "Open shortcut page" }).click();
  assert.match((await opened).url(), /^chrome:\/\/extensions/);
  await page.keyboard.press("Escape");
  await hint.waitFor({ state: "detached" });
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get("lg:settings"))["lg:settings"].seenAnyApp), true);
  await page.close();
  const again = await open();
  await again.waitForTimeout(300);
  assert.equal(await again.locator(".hint", { hasText: "in any app" }).count(), 0);
});
