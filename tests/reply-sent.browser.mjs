// What the popup says when Gmail's answer to a sent reply gets lost, in the production popup and worker.
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchExtension } from "./launchExtension.mjs";
import { serveHttps } from "./serveHttps.mjs";

const HOST = "gmail.googleapis.com";
const ME = "me@example.invalid";

test("a reply that went out without an answer from Gmail is not called unsent, with and without Undo", async (t) => {
  const drafts = new Set();
  const asked = [];
  let count = 0;
  let sends = true; // whether Gmail sends the mail before the connection breaks
  const port = await serveHttps(t, HOST, (request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; }).on("end", () => {
      const url = new URL(request.url, "https://" + HOST);
      const path = url.pathname.split("/users/me/")[1];
      const reply = (json, status = 200) => response.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }).end(JSON.stringify(json));
      if (path === "drafts/send") {
        const { id } = JSON.parse(body);
        asked.push(id);
        if (sends) drafts.delete(id);
        // The answer breaks off after its first byte. Chrome asks again by itself if it got nothing at all.
        response.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Content-Length": 20 });
        response.write("{", () => request.socket.destroy());
        return;
      }
      if (path === "drafts") {
        drafts.add("d" + ++count);
        reply({ id: "d" + count });
        return;
      }
      const draft = path.match(/^drafts\/(.+)$/)?.[1];
      if (draft) reply({}, drafts.has(draft) ? 200 : 404);
      else if (/^messages\/\d$/.test(path)) {
        const id = path.at(-1);
        reply({ id, threadId: id, internalDate: String(Date.now() - Number(id) * 60_000), snippet: "Preview", labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
          payload: { mimeType: "text/plain", body: { data: "SGk" }, headers: [{ name: "From", value: "Dana <dana@example.invalid>" }, { name: "To", value: ME }, { name: "Subject", value: "Mail " + id }] } });
      } else if (path === "labels/INBOX") reply({ messagesUnread: 3, messagesTotal: 3 });
      else if (path === "messages" && url.searchParams.getAll("labelIds").includes("INBOX")) reply({ messages: ["1", "2", "3"].map((id) => ({ id, threadId: id })) });
      else if (path === "settings/sendAs") reply({ sendAs: [{ sendAsEmail: ME, isPrimary: true }] });
      else reply({});
    });
  });
  const { context, worker } = await launchExtension(t, {
    hosts: [`${HOST}:443 127.0.0.1:${port}`],
    args: ["--ignore-certificate-errors", "--disable-features=LocalNetworkAccessChecks"],
  });
  const send = async (subject, sendDelay) => {
    await worker.evaluate(async ([me, sendDelay]) => {
      await chrome.storage.session.set({ ["grant:" + me]: { token: "test", expires: Date.now() + 3_600_000 } });
      await chrome.storage.local.set({
        "lg:accounts": [{ id: me, email: me, label: "Home", color: "blue", badge: false, notify: false }],
        "lg:settings": { interfaceLanguage: "en", seenHint: true, sendDelay },
      });
    }, [ME, sendDelay]);
    const page = await context.newPage();
    await page.goto(new URL("/index.html", worker.url()).href);
    const popup = page.locator("#root .lg");
    await popup.locator(".row-main").filter({ hasText: subject }).click();
    await popup.locator(".open-mail:visible").click();
    await page.keyboard.press("Shift+R");
    await popup.locator(".composer textarea").fill("Works for me");
    await popup.locator(".composer").getByRole("button", { name: /^Send/ }).click();
    await popup.getByText("Sending reply…").waitFor();
    return { page, popup };
  };

  for (const [subject, delay] of [["Mail 1", 5], ["Mail 2", 0]]) {
    const { page, popup } = await send(subject, delay);
    assert.equal(await popup.getByRole("button", { name: /^Undo/ }).count(), delay ? 1 : 0);
    await popup.getByText("Reply sent", { exact: true }).waitFor();
    assert.equal(await popup.getByText("wasn't sent").count(), 0);
    assert.equal(await popup.locator(".composer").count(), 0, "nothing invites sending it again");
    await page.close();
  }

  sends = false;
  const { popup } = await send("Mail 3", 0);
  await popup.getByText("Your reply wasn't sent. It's in Drafts in Gmail.").waitFor();
  assert.equal(await popup.locator(".composer textarea").inputValue(), "Works for me");
  assert.deepEqual(asked, ["d1", "d2", "d3"], "no reply is sent twice");
});
