// Deleting mail from the production popup against a stand-in for Gmail. No live mail is touched.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";

const ME = "me@example.invalid";

test("Delete moves mail to Trash, and Undo puts back exactly the labels it had", async (t) => {
  const { context, worker } = await launchExtension(t);
  const now = Date.now();
  const message = (id) => ({
    id, accountId: ME, from: { name: "Example", email: "sender@example.invalid" }, subject: "Mail " + id, snippet: "Preview",
    receivedAt: now - Number(id) * 60_000, important: true, to: [ME],
  });
  const messages = ["1", "2", "3", "4", "5"].map(message);
  // An old starred message that is read and archived.
  const kept = { ...message("9"), starred: true, unread: false };
  const bodies = Object.fromEntries([...messages, kept].map((m) => [encodeURIComponent(ME) + ":" + m.id, { paragraphs: ["Body " + m.id], attachments: [] }]));
  await worker.evaluate(async ({ me, list, starred, saved, at }) => {
    await chrome.storage.session.set({
      ["grant:" + me]: { token: "test", expires: at + 3_600_000 },
      ["lg:inbox:" + me]: { version: 3, updated: at, email: me, total: list.length, messages: list },
      "lg:starred": { version: 3, updated: at, messages: starred }, "lg:bodies": { version: 3, bodies: saved },
    });
    await chrome.storage.local.set({
      "lg:accounts": [{ id: me, email: me, label: "me", color: "blue", badge: false, notify: false }],
      "lg:settings": { interfaceLanguage: "en", seenHint: true },
    });
  }, { me: ME, list: messages, starred: [kept], saved: bodies, at: now });

  const labels = { ...Object.fromEntries(messages.map((m) => [m.id, ["INBOX", "UNREAD"]])), 9: ["STARRED"] };
  const before = structuredClone(labels);
  const calls = [];
  const refused = new Set();
  let hold = null;
  const page = await context.newPage();
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const request = route.request();
    const [, id, change] = new URL(request.url()).pathname.match(/\/messages\/(\d+)(\/modify)?$/) ?? [];
    if (!id) return route.fulfill({ status: 503, json: {} });
    if (!change) return route.fulfill({ json: { id, labelIds: labels[id] } });
    const { addLabelIds = [], removeLabelIds = [] } = request.postDataJSON();
    if (addLabelIds.includes("TRASH")) await hold;
    calls.push([id, addLabelIds.includes("TRASH") ? "trash" : removeLabelIds.includes("TRASH") ? "restore" : "other"]);
    if (refused.has(id)) return route.fulfill({ status: 400, json: {} });
    labels[id] = [...labels[id].filter((l) => !removeLabelIds.includes(l)), ...addLabelIds];
    return route.fulfill({ json: { id, labelIds: labels[id] } });
  });
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  const row = (id) => popup.locator(".row").filter({ hasText: "Mail " + id });
  const gone = (id) => row(id).waitFor({ state: "detached" });
  const sorted = (id) => [...labels[id]].sort();
  const settle = async (check) => {
    for (let i = 0; i < 100 && !check(); i++) await page.waitForTimeout(50);
    assert.ok(check(), JSON.stringify({ labels, calls }));
  };

  await popup.locator(".others-row").click();

  // From a row, with Undo pressed before Gmail has answered: the restore must still come last.
  let release;
  hold = new Promise((resolve) => { release = resolve; });
  await row("1").hover();
  await row("1").getByRole("button", { name: "Delete", exact: true }).click();
  await popup.getByText("Moved to Trash", { exact: true }).waitFor();
  await gone("1");
  await page.keyboard.press("u");
  await page.waitForTimeout(150);
  assert.deepEqual(calls, []);
  release();
  await row("1").waitFor();
  assert.deepEqual(calls, [["1", "trash"], ["1", "restore"]]);
  assert.deepEqual(sorted("1"), before[1]);

  // From the message view, after the message was marked as read: the shortcut deletes it and moves on.
  await worker.evaluate(() => chrome.storage.local.set({ "lg:settings": { interfaceLanguage: "en", seenHint: true, markOnOpen: true } }));
  await page.waitForTimeout(200);
  await row("1").locator(".row-main").click();
  await popup.getByText("Body 1", { exact: true }).waitFor();
  await settle(() => !labels[1].includes("UNREAD"));
  await worker.evaluate(() => chrome.storage.local.set({ "lg:settings": { interfaceLanguage: "en", seenHint: true } }));
  await page.waitForTimeout(200);
  await page.keyboard.press("#");
  await popup.getByText("Body 2", { exact: true }).waitFor();
  await settle(() => labels[1].includes("TRASH"));
  assert.deepEqual(sorted("1"), ["TRASH"]);
  await page.keyboard.press("u");
  await settle(() => !labels[1].includes("TRASH"));
  assert.deepEqual(sorted("1"), ["INBOX"], "still read, and back in the inbox");
  await page.keyboard.press("Escape");
  await row("2").waitFor();
  assert.equal(await row("1").count(), 0, "a read message doesn't come back as unread");

  // A selection, where Gmail refuses one: that one returns, and Undo covers the rest.
  refused.add("3");
  for (const id of ["2", "3", "4"]) await row(id).locator(".row-main").click({ modifiers: ["Shift"] });
  await popup.locator(".head-select").getByRole("button", { name: "Delete", exact: true }).click();
  await row("3").waitFor();
  await popup.getByText("2 messages moved to Trash", { exact: true }).waitFor();
  assert.equal(await row("2").count() + await row("4").count(), 0);
  await page.keyboard.press("u");
  await row("2").waitFor();
  await row("4").waitFor();
  assert.deepEqual([2, 4].map((id) => sorted(id)), [before[2], before[4]]);

  // Archived mail opened from Starred leaves that list, and Undo doesn't move it into the inbox.
  await page.keyboard.press("v");
  await page.keyboard.press("v");
  await row("9").locator(".row-main").click();
  await popup.getByText("Body 9", { exact: true }).waitFor();
  await popup.locator(".bar").getByRole("button", { name: "Delete", exact: true }).click();
  await popup.locator(".view-peek").waitFor({ state: "detached" }).catch(() => {});
  await gone("9");
  await settle(() => labels[9].includes("TRASH"));
  for (let i = 0; i < 40; i++) {
    if (!(await worker.evaluate(async () => (await chrome.storage.session.get("lg:starred"))["lg:starred"].messages.length))) break;
    await page.waitForTimeout(50);
  }
  assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get("lg:starred"))["lg:starred"].messages.length), 0);
  await page.keyboard.press("u");
  await row("9").waitFor();
  assert.deepEqual(sorted("9"), ["STARRED"]);
});

test("the delete button fits at every popup size, in both languages and themes", async (t) => {
  const { context, worker } = await launchExtension(t);
  const now = Date.now();
  const messages = ["1", "2"].map((id) => ({
    id, accountId: ME, from: { name: "A sender with quite a long name", email: "sender@example.invalid" }, subject: "Mail " + id, snippet: "Preview",
    receivedAt: now - Number(id) * 60_000, important: id === "1", to: [ME], body: ["Body"],
  }));
  await worker.evaluate(async ({ me, list, at }) => {
    await chrome.storage.session.set({
      ["grant:" + me]: { token: "test", expires: at + 3_600_000 },
      ["lg:inbox:" + me]: { version: 3, updated: at, email: me, total: list.length, messages: list },
    });
    await chrome.storage.local.set({ "lg:accounts": [{ id: me, email: me, label: "me", color: "blue", badge: false, notify: false }] });
  }, { me: ME, list: messages, at: now });
  const page = await context.newPage();
  await page.route("https://gmail.googleapis.com/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  await popup.locator(".others-row").click();
  const fits = (scope, container) => popup.locator(scope).evaluate((el, selector) => {
    const outer = el.closest(selector).getBoundingClientRect();
    const boxes = [...el.querySelectorAll(":scope > button, :scope > a, :scope > .menu-anchor > button")]
      .map((b) => b.getBoundingClientRect()).filter((b) => b.width).sort((a, b) => a.left - b.left);
    return boxes.every((b, i) => b.left >= outer.left && b.right <= outer.right + 0.5 && (!i || b.left >= boxes[i - 1].right - 0.5));
  }, container);
  for (const [interfaceLanguage, name] of [["en", "Delete"], ["zh-Hans", "删除"]]) {
    for (const [size, zoom] of [["small", 1], ["xlarge", 1.35]]) {
      for (const theme of ["light", "dark"]) {
        const label = `${interfaceLanguage}-${size}-${theme}`;
        await worker.evaluate((value) => chrome.storage.local.set({ "lg:settings": value }), { interfaceLanguage, size, theme, seenHint: true });
        await page.locator(`#root .lg[data-theme="${theme}"]:lang(${interfaceLanguage})[style*="zoom: ${zoom};"]`).waitFor();
        const shot = async (part) => process.env.FLIGHT_SHOTS && popup.screenshot({ path: `${process.env.FLIGHT_SHOTS}/trash-${part}-${label}.png` });
        for (const n of [0, 1]) {
          await popup.locator(".row").nth(n).hover();
          await popup.locator(".row").nth(n).getByRole("button", { name, exact: true }).waitFor();
          assert.ok(await fits(`.row >> nth=${n} >> .row-actions`, ".row"), `row ${n}: ${label}`);
          await page.waitForTimeout(150);
          await shot("row" + n);
        }
        await popup.locator(".row-main").last().click();
        await popup.locator(".bar").getByRole("button", { name, exact: true }).waitFor();
        assert.ok(await fits(".bar", ".view-peek"), "message view: " + label);
        await shot("peek");
        await page.keyboard.press("Escape");
        await popup.locator(".row").first().waitFor();
      }
    }
  }
});
