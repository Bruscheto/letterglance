// Opens every sample message in the production popup, sent the way Gmail sends it, and looks for its words on screen.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";

const ME = "me@example.invalid";
const FOLDER = new URL("mail/", import.meta.url);
const part = (mimeType, text) => ({ mimeType, body: { data: Buffer.from(text.replace(/\r?\n/g, "\r\n")).toString("base64url") } });

/** Mail with an attachment and inline pictures: the text is three levels down, after a plain version that should not be used. */
const nested = (html, separate) => ({ mimeType: "multipart/mixed", parts: [
  { mimeType: "multipart/related", parts: [{ mimeType: "multipart/alternative", parts: [part("text/plain", "Plain version"), separate ? { mimeType: "text/html", filename: "", body: { size: html.length, attachmentId: "text" } } : part("text/html", html)] }] },
  { mimeType: "application/pdf", filename: "terms.pdf", body: { size: 2048, attachmentId: "a1" } },
] });

/** Gmail sends the text of a large part separately. Every other sample arrives that way. */
const apart = (i) => i % 2 === 1;

test("every word of the sample mail is on screen in the popup", async (t) => {
  const names = (await readdir(FOLDER)).filter((name) => name.endsWith(".html"));
  const sources = await Promise.all(names.map((name) => readFile(new URL(name, FOLDER), "utf8")));
  const { context, worker } = await launchExtension(t);
  const updated = Date.now();
  const messages = names.map((name, i) => ({ id: String(i), threadId: String(i), accountId: ME, from: { name: "Example", email: "sender@example.invalid" },
    subject: "Sample " + name, snippet: "Preview", receivedAt: updated - i * 60_000, important: true, to: [ME] }));
  await worker.evaluate(async ([me, messages, updated]) => {
    await chrome.storage.session.set({ ["grant:" + me]: { token: "test", expires: updated + 3_600_000 },
      ["lg:inbox:" + me]: { version: 3, updated, email: me, total: messages.length, messages } });
    await chrome.storage.local.set({ "lg:accounts": [{ id: me, email: me, label: "Home", color: "blue", badge: false, notify: false }],
      "lg:settings": { interfaceLanguage: "en", seenHint: true } });
  }, [ME, messages, updated]);
  const page = await context.newPage();
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.match(/\/messages\/(\d+)$/)?.[1];
    const separate = url.pathname.match(/\/messages\/(\d+)\/attachments\/text$/)?.[1];
    if (separate) return route.fulfill({ json: part("text/html", sources[separate]).body });
    return id && url.searchParams.get("format") === "full"
      ? route.fulfill({ json: { threadId: id, internalDate: "0", payload: nested(sources[id], apart(Number(id))) } }) : route.fulfill({ status: 503, json: {} });
  });
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  await popup.getByText(messages[0].subject, { exact: true }).click();
  for (const [i, { subject }] of messages.entries()) {
    if (i) await popup.getByRole("button", { name: "Older message" }).click();
    await popup.getByRole("heading", { name: subject, exact: true }).waitFor();
    await popup.getByText("terms.pdf").waitFor();
    const { missing, overflow } = await popup.locator(".peek-body").evaluate((element, source) => {
      const letters = (text) => text.replace(/[^\p{L}\p{N}]+/gu, "");
      const { body } = new DOMParser().parseFromString(source, "text/html");
      for (const left of body.querySelectorAll("[data-left-out], style, script")) left.remove();
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const seen = letters(element.innerText);
      const missing = [];
      let at = 0;
      while (walker.nextNode()) {
        const words = letters(walker.currentNode.textContent);
        const found = seen.indexOf(words, at);
        if (found < 0) missing.push(words);
        else at = found + words.length;
      }
      return { missing, overflow: element.scrollWidth - element.clientWidth };
    }, sources[i]);
    assert.deepEqual(missing, [], subject);
    assert.equal(overflow, 0, subject + ": doesn't scroll sideways");
  }
});
