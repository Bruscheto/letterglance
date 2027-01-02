// Starred and search in the production popup: what they leave out, and which mail has files attached.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";

const ME = "me@example.invalid";

test("Starred and search say when Gmail has more, and mail with files shows a paperclip", async (t) => {
  const { context, worker } = await launchExtension(t);
  await worker.evaluate(async (me) => {
    await chrome.storage.session.set({ ["grant:" + me]: { token: "test", expires: Date.now() + 3_600_000 },
      ["lg:inbox:" + me]: { version: 3, updated: Date.now(), email: me, total: 0, messages: [] } });
    await chrome.storage.local.set({ "lg:accounts": [{ id: me, email: me, label: "Home", color: "blue", badge: false, notify: false }],
      "lg:settings": { interfaceLanguage: "en", seenHint: true } });
  }, ME);
  const starred = Array.from({ length: 30 }, (_, i) => String(i + 1));
  const page = await context.newPage();
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.split("/users/me/")[1];
    const q = url.searchParams.get("q") ?? "";
    const id = path.match(/^messages\/(\d+)$/)?.[1];
    if (id) {
      return route.fulfill({ json: { id, threadId: id, internalDate: String(Date.now() - Number(id) * 60_000), snippet: "Preview", labelIds: ["STARRED"],
        payload: { headers: [{ name: "From", value: `"Dana \\"DJ\\" Lee" <dana@example.invalid>` }, { name: "To", value: ME }, { name: "Subject", value: "Mail " + id }] } } });
    }
    if (path === "labels/INBOX") return route.fulfill({ json: { messagesUnread: 0, messagesTotal: 30 } });
    if (path !== "messages") return route.fulfill({ json: {} });
    const few = q.includes("few");
    const isListed = url.searchParams.getAll("labelIds").includes("STARRED") || q.includes("plan") || few;
    const ids = !isListed || q.includes("is:unread") || url.searchParams.getAll("labelIds").includes("UNREAD") ? [] : q.includes("has:attachment") ? ["2"] : few ? ["3"] : starred;
    return route.fulfill({ json: { messages: ids.slice(0, Number(url.searchParams.get("maxResults"))).map((key) => ({ id: key, threadId: key })) } });
  });
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  await popup.waitFor();
  await page.keyboard.press("v");
  await page.keyboard.press("v");
  const rows = popup.locator(".row-main");
  await popup.getByText("Mail 1", { exact: true }).waitFor();
  assert.equal(await rows.count(), 25);
  const clips = popup.getByLabel("Has attachment");
  assert.equal(await clips.count(), 1);
  assert.equal(await popup.locator(".row").filter({ has: page.getByLabel("Has attachment") }).getByText("Mail 2", { exact: true }).count(), 1);
  assert.ok(await popup.getByText('Dana "DJ" Lee').count() > 0);
  const note = popup.getByText("Only the newest 25 from each account are shown.");
  const link = popup.getByRole("link", { name: "See all in Gmail" });
  await note.waitFor();
  assert.match(await link.getAttribute("href"), /authuser=me%40example\.invalid#starred$/);

  await page.keyboard.press("v");
  await page.keyboard.press("/");
  await page.keyboard.type("plan b");
  await note.waitFor();
  assert.match(await link.getAttribute("href"), /#search\/plan%20b$/);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("few");
  await popup.getByText("Mail 3", { exact: true }).waitFor();
  assert.equal(await note.count(), 0, "nothing is left out");
});
