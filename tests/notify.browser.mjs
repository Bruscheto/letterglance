// From new mail in Gmail to a Chrome notification: the production worker, Chrome's own alarm, network, storage and
// notifications, against a local stand-in for the Gmail API.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { launchExtension } from "./launchExtension.mjs";

const ME = "me@example.invalid";
const FRIEND = "priya@example.invalid";
const WAIT_MS = 15_000;

/** Unread mail, newest last. The user has written to FRIEND before. */
const inbox = [];
const receive = (id, from, subject) => inbox.push({ id, from, subject, receivedAt: Date.now() });

function answer(url) {
  const path = url.pathname.replace("/gmail/v1/users/me/", "");
  const query = url.searchParams.get("q");
  if (path === "labels/INBOX") return { messagesUnread: inbox.length };
  if (path === "labels") return { labels: [] };
  if (path === "settings/sendAs") return { sendAs: [{ sendAsEmail: ME }] };
  if (path === "messages" && query) return { messages: query === "in:sent to:" + FRIEND ? [{ id: "sent", threadId: "sent" }] : [] };
  if (path === "messages" && url.searchParams.getAll("labelIds").includes("SPAM")) return { messages: [] };
  if (path === "messages") return { messages: inbox.toReversed().map(({ id }) => ({ id, threadId: "t" + id })) };
  const message = inbox.find(({ id }) => path === "messages/" + id);
  return message && {
    id: message.id, threadId: "t" + message.id, internalDate: String(message.receivedAt), snippet: "Hello", labelIds: ["INBOX", "UNREAD"],
    payload: { headers: [{ name: "From", value: message.from }, { name: "To", value: ME }, { name: "Subject", value: message.subject }] },
  };
}

async function serveGmail(t) {
  const folder = await mkdtemp(join(tmpdir(), "letterglance-gmail-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
  await promisify(execFile)("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=gmail.googleapis.com", "-keyout", key, "-out", cert]);
  const server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (request, response) => {
    const body = answer(new URL(request.url, "https://gmail.googleapis.com"));
    response.writeHead(body ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(body ?? {}));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return server.address().port;
}

async function until(read, isDone, what) {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const value = await read();
    if (isDone(value)) return value;
    if (Date.now() > deadline) assert.fail(`Timed out waiting for ${what}; last saw ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

test("new mail from someone the user knows raises one Chrome notification", async (t) => {
  const port = await serveGmail(t);
  const { worker } = await launchExtension(t, { hosts: ["gmail.googleapis.com 127.0.0.1:" + port], args: ["--ignore-certificate-errors"] });
  const notifications = () => worker.evaluate(async () => Object.keys(await chrome.notifications.getAll()));
  const checkedAt = () => worker.evaluate(async (id) => (await chrome.storage.session.get("lg:checkedAt"))["lg:checkedAt"]?.[id] ?? 0, ME);
  /** Makes the worker's own alarm due now instead of within 30 seconds, and waits for the check it starts. */
  const alarmCheck = async () => {
    const before = await checkedAt();
    await worker.evaluate(() => chrome.alarms.create("check", { when: Date.now(), periodInMinutes: 0.5 }));
    await until(checkedAt, (at) => at > before, "a background check");
  };

  receive("1", `Priya <${FRIEND}>`, "Already here");
  await worker.evaluate(async (id) => {
    await chrome.storage.session.set({ ["grant:" + id]: { token: "test", expires: Date.now() + 3_600_000 } });
    await chrome.storage.local.set({ "lg:settings": { interfaceLanguage: "en" }, "lg:accounts": [{ id, email: id, label: "Me", color: "blue", badge: true, notify: true }] });
  }, ME);
  await until(() => worker.evaluate(() => chrome.action.getBadgeText({})), (badge) => badge === "1", "the first check");
  assert.deepEqual(await notifications(), [], "mail from before the first check does not notify");

  receive("2", "News <newsletter@example.invalid>", "This week");
  receive("3", `Priya <${FRIEND}>`, "Lunch tomorrow?");
  await alarmCheck();
  const [id] = await until(notifications, (ids) => ids.length > 0, "a notification");
  assert.equal(id, `msg|${ME}|3|t3`);
  assert.deepEqual(await notifications(), [id], "the newsletter stays quiet");
  assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "2");
  await until(() => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length),
    (pages) => pages === 1, "the page that plays the new-mail sound");

  await until(() => worker.evaluate(async (account) => Object.keys((await chrome.storage.session.get("lg:known"))["lg:known"]?.[account] ?? {}).length, ME),
    (known) => known === 3, "the mail to count as seen");
  await worker.evaluate((shown) => chrome.notifications.clear(shown), id);
  await alarmCheck();
  await alarmCheck();
  assert.deepEqual(await notifications(), [], "the same mail does not notify twice");
});
