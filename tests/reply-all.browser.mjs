// Replying to everyone from the production popup to a local stand-in for Gmail. Nothing reaches a live mailbox.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";
import { serveHttps } from "./serveHttps.mjs";

const ME = "me@example.invalid";
const HOST = "gmail.googleapis.com";
const MAIL = {
  1: { Subject: "Team review", To: `Me <${ME}>, "Me too" <alias@example.invalid>`, Cc: 'Marcus <marcus@example.invalid>, "Okafor, Dana" <dana@example.invalid>' },
  2: { Subject: "Just us", To: ME },
};

/** The message as Gmail returns it, with the headers the popup asked for. */
function gmailMessage(id, asked) {
  const headers = Object.entries({ From: "Priya <priya@example.invalid>", ...MAIL[id] }).map(([name, value]) => ({ name, value }));
  return {
    id, threadId: "t" + id, internalDate: String(Date.now() - Number(id) * 60_000), snippet: "Preview", labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
    payload: { mimeType: "text/plain", headers: asked.length ? headers.filter((h) => asked.includes(h.name)) : headers, body: { data: "SGk" } },
  };
}

test("Reply all sends to exactly the people it lists, and Undo brings the choice back, also after reopening", async (t) => {
  const drafts = new Map();
  const sent = [];
  let count = 0;
  const port = await serveHttps(t, HOST, (request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; }).on("end", () => {
      const { pathname, searchParams } = new URL(request.url, "https://" + HOST);
      const id = pathname.match(/\/drafts\/(d\d+)$/)?.[1];
      let answer = {};
      if (request.method === "POST" && pathname.endsWith("/drafts")) {
        answer = { id: "d" + ++count };
        drafts.set(answer.id, JSON.parse(body).message.raw);
      } else if (request.method === "POST" && pathname.endsWith("/drafts/send")) sent.push(JSON.parse(body).id);
      else if (id && request.method === "DELETE") drafts.delete(id);
      else if (id) answer = { message: { raw: drafts.get(id) } };
      else if (pathname.endsWith("/messages") && searchParams.getAll("labelIds").includes("INBOX")) answer = { messages: Object.keys(MAIL).map((key) => ({ id: key, threadId: "t" + key })) };
      else if (/\/messages\/\d$/.test(pathname)) answer = gmailMessage(pathname.at(-1), searchParams.getAll("metadataHeaders"));
      else if (pathname.endsWith("/labels/INBOX")) answer = { messagesUnread: 2, messagesTotal: 2 };
      else if (pathname.endsWith("/sendAs")) answer = { sendAs: [{ sendAsEmail: ME, isPrimary: true }, { sendAsEmail: "alias@example.invalid" }] };
      response.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }).end(JSON.stringify(answer));
    });
  });
  const { context, worker } = await launchExtension(t, {
    hosts: [`${HOST}:443 127.0.0.1:${port}`],
    args: ["--ignore-certificate-errors", "--disable-features=LocalNetworkAccessChecks"],
  });
  const now = Date.now();
  await worker.evaluate(async ({ me, at }) => {
    await chrome.storage.session.set({
      ["grant:" + me]: { token: "test", expires: at + 3_600_000 },
    });
    await chrome.storage.local.set({
      "lg:accounts": [{ id: me, email: me, label: "me", color: "blue", badge: false, notify: false }],
      "lg:settings": { interfaceLanguage: "en", sendDelay: 30 },
    });
  }, { me: ME, at: now });

  const open = async () => {
    const page = await context.newPage();
    await page.goto(new URL("/index.html", worker.url()).href);
    const popup = page.locator("#root .lg");
    await popup.locator(".row-main").first().waitFor();
    return { page, popup, composer: popup.locator(".composer") };
  };
  const headers = () => Buffer.from([...drafts.values()].at(-1), "base64url").toString().split("\r\n\r\n")[0].replace(/\r\n /g, " ");
  const checked = (composer) => composer.getByRole("radio", { checked: true }).innerText();

  let { page, popup, composer } = await open();
  await popup.locator(".row-main").filter({ hasText: "Team review" }).click();
  await popup.locator(".open-mail:visible").click();
  await page.keyboard.press("Shift+R");
  assert.equal(await checked(composer), "Sender only");
  assert.match(await composer.locator(".composer-name").innerText(), /^Priya$/);
  await composer.getByRole("radio", { name: "Reply all (3)" }).click();
  assert.equal(await composer.locator(".composer-name").innerText(), "Priya, Marcus, and Okafor, Dana");
  // The click leaves the user typing.
  await page.keyboard.type("Works for me");
  await composer.getByRole("button", { name: /^Send to 3/ }).click();
  await popup.getByText("Sending to 3 people…").waitFor();
  assert.match(headers(), /^To: "Priya" <priya@example.invalid>$/m);
  assert.match(headers(), /^Cc: "Marcus" <marcus@example.invalid>, "Okafor, Dana" <dana@example.invalid>$/m);

  await page.keyboard.press("u");
  await composer.waitFor();
  assert.equal(await checked(composer), "Reply all (3)");
  assert.equal(await composer.locator("textarea").inputValue(), "Works for me");
  await composer.getByRole("button", { name: /^Send to 3/ }).click();
  await popup.getByText("Sending to 3 people…").waitFor();
  await page.close();

  ({ page, popup, composer } = await open());
  await popup.getByText("Sending reply…").waitFor();
  await page.keyboard.press("u");
  await popup.getByText("Not sent.").waitFor();
  await popup.locator(".row-main").filter({ hasText: "Team review" }).click();
  await popup.locator(".open-mail:visible").click();
  await page.keyboard.press("Shift+R");
  assert.equal(await checked(composer), "Reply all (3)");
  assert.equal(await composer.locator("textarea").inputValue(), "Works for me");

  await composer.getByRole("radio", { name: "Sender only" }).click();
  await composer.getByRole("button", { name: /^Send / }).click();
  await popup.getByText("Sending reply…").waitFor();
  assert.match(headers(), /^To: "Priya" <priya@example.invalid>$/m);
  assert.doesNotMatch(headers(), /^Cc:/m);

  // Nobody else got this one, so there is nothing to choose, whatever the shortcut.
  await page.keyboard.press("j");
  await popup.locator(".peek-subject").filter({ hasText: "Just us" }).waitFor();
  await page.keyboard.press("Shift+A");
  await composer.waitFor();
  assert.equal(await composer.getByRole("radio").count(), 0);
  assert.equal(await composer.locator(".composer-name").innerText(), "Priya");
  assert.deepEqual(sent, []);
});
