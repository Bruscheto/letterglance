// Doing the same thing again and again, such as pressing R, in the production popup and worker against a stand-in for Gmail that answers with a delay.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";
import { serveHttps } from "./serveHttps.mjs";

const HOST = "gmail.googleapis.com";
const ME = "me@example.invalid";
/** More than the popup lists at once, so reading mail brings older unread from unknown senders into the list. */
const COUNT = 90;
const PRESSES = 10;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `isImportant` mail needs the user at once; the rest waits for a lookup of its sender and then can wait. */
async function openPopup(t, isImportant, verdict) {
  const now = Date.now();
  const mail = Array.from({ length: COUNT }, (_, i) => ({ id: "m" + i, labels: ["INBOX", "UNREAD", ...(isImportant(i) ? ["IMPORTANT"] : [])] }));
  const answer = (url, body) => {
    const path = url.pathname.split("/users/me/")[1];
    const [, number, change] = path.match(/^messages\/m(\d+)(\/modify)?$/) ?? [];
    const item = mail[number];
    if (change) {
      const { addLabelIds = [], removeLabelIds = [] } = JSON.parse(body);
      item.labels = [...item.labels.filter((label) => !removeLabelIds.includes(label)), ...addLabelIds];
      return {};
    }
    if (item) {
      return { id: item.id, threadId: item.id, internalDate: String(now - number * 60_000), snippet: "Preview", labelIds: item.labels,
        payload: { mimeType: "text/plain", body: { data: Buffer.from("Text " + number).toString("base64url") },
          headers: [{ name: "From", value: `Dana ${number} <dana${number}@example.invalid>` }, { name: "To", value: ME }, { name: "Subject", value: "Mail " + number }] } };
    }
    if (path === "labels/INBOX") return { messagesUnread: mail.filter((m) => m.labels.includes("UNREAD")).length, messagesTotal: COUNT };
    if (path === "settings/sendAs") return { sendAs: [{ sendAsEmail: ME }] };
    const wanted = url.searchParams.getAll("labelIds");
    if (path !== "messages" || url.searchParams.get("q") || wanted.includes("SPAM")) return {};
    return { messages: mail.filter((m) => wanted.every((label) => m.labels.includes(label))).slice(0, Number(url.searchParams.get("maxResults"))).map(({ id }) => ({ id, threadId: id })) };
  };
  const port = await serveHttps(t, HOST, (request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; }).on("end", async () => {
      const value = JSON.stringify(answer(new URL(request.url, "https://" + HOST), body));
      await sleep(100);
      response.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }).end(value);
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
      "lg:settings": { interfaceLanguage: "en", seenHint: true, seenAnyApp: true },
    });
  }, ME);
  const page = await context.newPage();
  await page.goto(new URL("/index.html", worker.url()).href);
  await page.locator("#root .summary").filter({ has: page.locator(".fold-control") }).filter({ hasText: verdict }).waitFor({ timeout: 20_000 });
  await sleep(1500);
  return page;
}

/** Presses R quickly and returns what each frame showed, until a while after the last press. */
async function pressR(page) {
  await page.evaluate(() => {
    window.frames = [];
    const look = () => {
      const text = document.querySelector(".peek-body");
      window.frames.push({ plane: Boolean(document.querySelector("#root .fold-control")), verdict: document.querySelector("#root .verdict")?.textContent,
        subject: text?.querySelector("h2").textContent, opacity: text && Number(getComputedStyle(text).opacity) });
      requestAnimationFrame(look);
    };
    look();
  });
  for (let i = 0; i < PRESSES; i++) {
    await page.keyboard.press("r");
    await sleep(200);
  }
  await sleep(2500);
  return page.evaluate(() => window.frames);
}

test("the plane and title stay while R is pressed again and again in the list", async (t) => {
  const page = await openPopup(t, (i) => i % 2 === 0, "need attention");
  await page.keyboard.press("j");
  const frames = await pressR(page);
  assert.equal(await page.getByText("Mail 0", { exact: true }).count(), 0, "mail was marked as read");
  assert.equal(frames.filter((frame) => !frame.plane).length, 0, "frames without the plane");
});

test("with nothing that needs the user, reading the rest keeps the answer", async (t) => {
  const page = await openPopup(t, () => false, "Nothing clearly needs you");
  await page.locator(".others-row").click();
  await page.keyboard.press("j");
  const frames = await pressR(page);
  assert.equal(await page.getByText("Mail 0", { exact: true }).count(), 0, "mail was marked as read");
  assert.deepEqual([...new Set(frames.map((frame) => frame.verdict))], ["Nothing clearly needs you"]);
});

test("in the message view, only the first of several quick steps fades", async (t) => {
  const page = await openPopup(t, () => true, "need attention");
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await sleep(800);
  const frames = await pressR(page);
  const faded = new Set(frames.filter((frame) => frame.opacity < 1).map((frame) => frame.subject));
  assert.equal(frames.at(-1).subject, "Mail " + PRESSES);
  assert.deepEqual([...faded], ["Mail 1"]);
});

/** Counts the animations that start while something is done ten times quickly. */
async function repeat(page, act) {
  await page.evaluate(() => {
    window.started = [];
    document.addEventListener("animationstart", ({ animationName }) => window.started.push(animationName), true);
  });
  for (let i = 0; i < PRESSES; i++) {
    await act(i);
    await sleep(200);
  }
  await sleep(500);
  return page.evaluate(() => window.started);
}

test("switching between accounts quickly fades the title once", async (t) => {
  const page = await openPopup(t, () => true, "need attention");
  const started = await repeat(page, (i) => page.keyboard.press(i % 2 ? "0" : "1"));
  assert.equal(started.filter((name) => name === "title-change").length, 1);
});

test("clicking Mark as read through several messages fades the text once", async (t) => {
  const page = await openPopup(t, () => true, "need attention");
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await sleep(800);
  const started = await repeat(page, () => page.locator(".peek-actions .primary-btn").click({ force: true }));
  assert.notEqual(await page.locator(".peek-subject").textContent(), "Mail 1", "several messages were marked as read");
  assert.equal(started.filter((name) => name === "lg-leave-up").length, 1);
});
