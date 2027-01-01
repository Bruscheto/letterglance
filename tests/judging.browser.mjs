// What opening the popup asks Gmail and the AI provider for. The production extension against local stand-ins for both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSENT_VERSION } from "../src/ai/prompts.ts";
import { launchExtension } from "./launchExtension.mjs";
import { serveHttps } from "./serveHttps.mjs";

const ME = "me@example.invalid";
const WAIT_MS = 15_000;
const KINDS = ["todo", "other", "other"];

async function until(isDone, what) {
  const deadline = Date.now() + WAIT_MS;
  while (!(await isDone())) {
    assert.ok(Date.now() < deadline, "Timed out waiting for " + what);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Unread mail no local rule puts forward, so the verdict depends on Assist. */
async function start(t, { kinds = KINDS } = {}) {
  const now = Date.now();
  const mail = Array.from({ length: kinds.length }, (_, i) => ({ id: "m" + i, subject: "Notice " + i, receivedAt: now - (i + 1) * 60_000 }));
  const gmail = [];
  const asked = [];
  /** Holds the provider's answers until released. */
  const gate = { open: Promise.resolve() };
  const gmailAnswer = (url) => {
    const path = url.pathname.replace("/gmail/v1/users/me/", "");
    if (path === "labels/INBOX") return { messagesUnread: mail.length };
    if (path === "labels") return { labels: [] };
    if (path === "settings/sendAs") return { sendAs: [{ sendAsEmail: ME }] };
    if (path === "messages" && (url.searchParams.get("q") || url.searchParams.getAll("labelIds").includes("SPAM"))) return { messages: [] };
    if (path === "messages") return { messages: mail.map(({ id }) => ({ id, threadId: id })) };
    const item = mail.find(({ id }) => path === "messages/" + id);
    return item && { id: item.id, threadId: item.id, internalDate: String(item.receivedAt), snippet: "Preview", labelIds: ["INBOX", "UNREAD"],
      payload: { headers: [{ name: "From", value: "Office <office@example.invalid>" }, { name: "To", value: "list@example.invalid" }, { name: "Subject", value: item.subject }] } };
  };
  const port = await serveHttps(t, "gmail.googleapis.com", (request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; }).on("end", async () => {
      const send = (status, value) => response.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" })
        .end(JSON.stringify(value));
      if (request.method === "OPTIONS") return send(200, {});
      if (request.headers.host.startsWith("gmail")) {
        gmail.push(request.url);
        const value = gmailAnswer(new URL(request.url, "https://gmail.googleapis.com"));
        return send(value ? 200 : 404, value ?? {});
      }
      const subjects = [...JSON.parse(body).input.matchAll(/^Subject: (.*)$/gm)].map(([, subject]) => subject);
      asked.push(subjects);
      await gate.open;
      const emails = subjects.map((_, i) => ({ n: i + 1, kind: kinds[i] ?? "other", ask: kinds[i] === "todo" ? "Wants the form back" : "" }));
const text = JSON.stringify({ emails });
      const completed = { type: "response.completed", response: { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }] } };
      response.writeHead(200, { "Content-Type": "text/event-stream" }).end(`event: response.completed\ndata: ${JSON.stringify(completed)}\n\n`);
    });
  });
  const { context, worker } = await launchExtension(t, {
    hosts: ["gmail.googleapis.com", "api.openai.com"].map((host) => `${host}:443 127.0.0.1:${port}`),
    args: ["--ignore-certificate-errors", "--disable-features=LocalNetworkAccessChecks"],
    hostPermissions: ["https://api.openai.com/*"],
  });
  await worker.evaluate(async ({ me, mail, consentVersion }) => {
    // The key as src/ai/vault.ts seals it.
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await new Promise((resolve, reject) => {
      const open = indexedDB.open("letterglance-vault", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("keys");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const put = open.result.transaction("keys", "readwrite");
        put.objectStore("keys").put(key, "assist");
        put.oncomplete = () => { open.result.close(); resolve(); };
      };
    });
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const base64 = (bytes) => btoa(String.fromCharCode(...bytes));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode("sk-test")));
    await chrome.storage.session.set({
      ["grant:" + me]: { token: "test", expires: Date.now() + 3_600_000 },
      ["lg:glance:" + me]: { self: [me], sent: {}, starred: {}, lookedUp: mail.map((m) => m.id), labels: {}, marked: {}, marksAt: Date.now() },
      ["lg:inbox:" + me]: { version: 3, updated: Date.now(), email: me, total: mail.length, messages: mail.map((m) => ({
        ...m, threadId: m.id, accountId: me, from: { name: "Office", email: "office@example.invalid" }, snippet: "Preview", to: ["list@example.invalid"] })) },
    });
    await chrome.storage.local.set({
      "lg:assist": { provider: "openai", model: "gpt-6-luna", sealedKey: { iv: base64(iv), data: base64(data) }, consentVersion, consentedAt: 1, judge: true },
      "lg:settings": { interfaceLanguage: "en" }, "lg:accounts": [{ id: me, email: me, label: "me", color: "blue", badge: false, notify: false }],
    });
  }, { me: ME, mail, consentVersion: CONSENT_VERSION });
  await until(() => gmail.some((url) => url.includes("labels/INBOX")), "the worker's first check");
  await until(() => worker.evaluate(async (me) => Boolean((await chrome.storage.session.get("lg:checkedAt"))["lg:checkedAt"]?.[me]), ME), "the first check to end");
  const url = new URL("/index.html", worker.url()).href;
  const judged = () => worker.evaluate(async () => Object.values((await chrome.storage.session.get("lg:judged"))["lg:judged"]?.judged ?? {}).length);
  /** Opens the popup and records every verdict it shows, in order. */
  const open = async () => {
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.verdicts = [];
      new MutationObserver(() => {
        const text = document.querySelector("#root .verdict")?.textContent;
        if (text && text !== window.verdicts.at(-1)) window.verdicts.push(text);
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await page.goto(url);
    await page.locator("#root .verdict").waitFor();
    return { page, verdicts: () => page.evaluate(() => window.verdicts) };
  };
  const age = (ms) => worker.evaluate(async ({ key, by }) => {
    const { [key]: inbox } = await chrome.storage.session.get(key);
    await chrome.storage.session.set({ [key]: { ...inbox, updated: Date.now() - by } });
  }, { key: "lg:inbox:" + ME, by: ms });
  return { worker, mail, gmail, asked, gate, judged, open, age };
}

const NOTHING = "Nothing needs you";
const CHECKING = "Checking what needs you…";
const settle = (page) => page.waitForTimeout(700);

test("opening again shows what was judged before and sends nothing", async (t) => {
  const { gmail, asked, judged, open } = await start(t);
  const first = await open();
  await until(async () => await judged() === 3, "the judgements");
  await first.page.getByText("Wants the form back").waitFor();
  await first.page.close();
  const before = gmail.length;
  const again = await open();
  await settle(again.page);
  t.diagnostic(`asked ${asked.length}, Gmail requests on reopening ${gmail.length - before}, verdicts ${JSON.stringify(await again.verdicts())}`);
  assert.equal(asked.length, 1);
  assert.deepEqual(await again.verdicts(), ["1needs attention"], "the first frame already has the answer");
});

test("closing the popup before Assist answers doesn't send the same mail again", async (t) => {
  const { asked, gate, judged, open } = await start(t);
  const answer = Promise.withResolvers();
  gate.open = answer.promise;
  const first = await open();
  await until(() => asked.length === 1, "the first request");
  await first.page.close();
  const second = await open();
  await settle(second.page);
  assert.equal(asked.length, 1, "the reopened popup waits for the request already on its way");
  assert.equal((await second.verdicts()).at(-1), CHECKING);
  await second.page.close();
  answer.resolve();
  await until(async () => await judged() === 3, "the answer to be kept with the popup closed");
  const third = await open();
  await settle(third.page);
  assert.equal(asked.length, 1);
  assert.deepEqual(await third.verdicts(), ["1needs attention"]);
});

test("a recent answer stays on screen while Gmail is checked again, an old one doesn't", async (t) => {
  const { gmail, asked, judged, open, age } = await start(t, { kinds: ["other", "other"] });
  const first = await open();
  await until(async () => await judged() === 2, "the judgements");
  await first.page.close();
  for (const [minutes, verdicts] of [[2, [NOTHING]], [60, [CHECKING, NOTHING]]]) {
    await age(minutes * 60_000);
    const before = gmail.length;
    const again = await open();
    await until(() => gmail.length > before, "Gmail to be asked for new mail");
    await settle(again.page);
    assert.deepEqual(await again.verdicts(), verdicts, minutes + " minutes old");
    assert.ok(gmail.slice(before).every((path) => !/messages\/m/.test(path)), "mail already here is not loaded again");
    await again.page.close();
  }
  assert.equal(asked.length, 1);
});
