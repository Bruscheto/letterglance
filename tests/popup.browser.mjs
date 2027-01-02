// Run against an isolated copy of the production popup. No personal profile, OAuth client or live mail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { knownKey } from "../src/shared/messageKey.ts";
import { launchExtension } from "./launchExtension.mjs";
import { serveHttps } from "./serveHttps.mjs";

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
      // Sample at the handoff, before a second fade could finish.
      window.openingAnimations = document.querySelector("#root .lg").getAnimations({ subtree: true })
        .map(animation => animation.animationName);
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
    const animations = await page.evaluate(() => window.openingAnimations);
    assert.ok(!animations.includes("title-change") && !animations.includes("lg-open"), animations.join(", "));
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
  const picker = popup.locator(".account-picker .pick");
  const dots = picker.locator(".account-dot-target");
  const quick = popup.locator(".account-quick");
  // Let the hover delay elapse over the label, including after crossing the dots.
  await dots.hover();
  await picker.locator(".account-label").hover();
  await page.waitForTimeout(250);
  assert.equal(await quick.count(), 0);
  await dots.hover();
  const work = quick.getByRole("button", { name: "work", exact: true });
  await work.waitFor();
  const accountLayout = () => popup.locator(".account-picker").evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished));
    const parts = el.querySelectorAll(".swatch, .account-label, .pick svg");
    return Array.from(parts, part => [part.getBoundingClientRect().x, getComputedStyle(part).opacity]);
  });
  const spread = await accountLayout();
  await work.hover();
  assert.equal(await picker.innerText(), "work");
  assert.equal(await popup.getByText("home mail 1", { exact: true }).count(), 1);
  await picker.hover();
  assert.equal(await picker.innerText(), "All accounts");
  assert.equal(await picker.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await work.hover();
  await work.click();
  await quick.locator('[aria-pressed="true"][aria-label="work"]').waitFor();
  await picker.hover();
  assert.deepEqual(await accountLayout(), spread, "Choosing a dot must not move the label, caret or dots");
  assert.equal(await picker.innerText(), "work");
  assert.equal(await popup.getByText("home mail 1", { exact: true }).count(), 0);
  await quick.getByRole("button", { name: "All accounts", exact: true }).click();
  await popup.locator(".status").hover();
  await quick.waitFor({ state: "detached" });
  await dots.hover();
  await quick.waitFor();
  await page.keyboard.press("Escape");
  await quick.waitFor({ state: "detached" });
  assert.equal(await picker.innerText(), "All accounts");
  // Spreading dots under a stationary pointer must not turn a menu click into a filter change.
  await popup.locator(".status").hover();
  await dots.hover();
  await quick.waitFor();
  await page.mouse.down();
  await page.mouse.up();
  await popup.locator(".account-picker .menu").waitFor();
  assert.equal(await picker.innerText(), "All accounts");
  await page.keyboard.press("Escape");
  for (const { label } of accounts) {
    await popup.getByText(label + " mail 1", { exact: true }).click();
    const preview = popup.locator(".priority.expanded");
    await preview.getByText("Preview", { exact: true }).filter({ visible: true }).waitFor();
    await preview.getByRole("button", { name: "Read in full" }).click();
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
  await popup.locator(".failure").waitFor();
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
  await popup.locator(".account-more button").last().click();
  await popup.locator(".menu-danger").click();
  await popup.locator(".confirm .danger-btn").click();
  await popup.getByRole("button", { name: "Choose a Google account" }).waitFor();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(url);
  await reopened.locator("#root .login-connect").waitFor();
  assert.equal(await reopened.locator(".row-main").count(), 0);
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
    for (const [size, zoom, theme] of [["small", 1, "light"], ["small", 1, "dark"], ["xlarge", 1.35, "light"], ["xlarge", 1.35, "dark"]]) {
      const settings = { ...data.local["lg:settings"], interfaceLanguage, size, theme };
      await worker.evaluate((value) => chrome.storage.local.set({ "lg:settings": value }), settings);
      await page.locator(`#root .lg[data-theme="${theme}"][style*="zoom: ${zoom};"]`).waitFor();
      await page.locator(`#root .lg:lang(${interfaceLanguage})`).waitFor();
      // From the top of the list to its last visible pixels, including where the largest size has no room on either side.
      for (const place of [0, 0.25, 0.5, 0.75, 1]) {
        const at = `${interfaceLanguage}, ${theme}, ${size}, ${place} of the way down`;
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

test("Flight in the extension follows the inbox and stays inside the popup", async (t) => {
  const { context, worker } = await launchExtension(t);
  const data = fixture();
  delete data.session["lg:spam:" + accounts[1].id];
  data.local["lg:settings"] = { interfaceLanguage: "en", seenHint: true, size: "small", theme: "light" };
  for (const account of accounts) {
    data.session["lg:glance:" + account.id] = {
      self: [account.id], sent: { "sender@example.invalid": true }, starred: {},
      labels: {}, marked: {}, marksAt: Date.now(),
    };
    const inbox = data.session["lg:inbox:" + account.id];
    inbox.messages[0].subject = "Design review / 设计评审 " + "Q4 milestones ".repeat(7);
    inbox.messages[0].attachment = true;
    inbox.messages[0].starred = true;
    inbox.messages[0].from.name = "Jamie Lee / Studio " + "Product ".repeat(6);
    inbox.messages.at(-1).bulk = true;
  }
  await load(worker, data);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const mutations = [];
  await page.route("https://gmail.googleapis.com/**", async route => {
    const request = route.request();
    if (request.method() === "POST") mutations.push(request.postDataJSON());
    await route.fulfill({ json: {} });
  });
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  const paper = popup.locator(".summary canvas.paper");
  await paper.waitFor();
  const shot = async name => {
    if (!process.env.FLIGHT_SHOTS) return;
    await page.waitForTimeout(350);
    await popup.screenshot({ path: process.env.FLIGHT_SHOTS + "/" + name + ".png" });
  };
  const waitCount = n => page.waitForFunction(n => document.querySelectorAll("#root .priority").length === n, n);
  await waitCount(8);
  await shot("extension-inbox");
  const settings = async (interfaceLanguage, theme, size) => {
    await worker.evaluate(value => chrome.storage.local.set({ "lg:settings": value }), { interfaceLanguage, theme, size, seenHint: true });
    await page.locator(`#root .lg[data-theme="${theme}"]:lang(${interfaceLanguage})[style*="zoom: ${size === "small" ? 1 : 1.35};"]`).waitFor();
  };
  for (const lang of ["en", "zh-Hans"]) {
    for (const size of ["small", "xlarge"]) {
      for (const theme of ["light", "dark"]) {
        await settings(lang, theme, size);
        const box = await popup.boundingBox();
        assert.ok(box.height <= 600 && box.width <= 800);
        await page.setViewportSize({ width: Math.ceil(box.width), height: Math.ceil(box.height) });
        const pick = popup.locator(".account-picker .pick");
        await pick.locator(".account-dot-target").hover();
        const quick = popup.locator(".account-quick");
        await quick.waitFor();
        const strip = await quick.boundingBox();
        assert.ok(strip.x >= 0 && strip.x + strip.width <= box.width + 1);
        await pick.click();
        await quick.waitFor({ state: "detached" });
        const menu = popup.locator(".account-picker .menu");
        await menu.waitFor();
        assert.equal(await menu.getByRole("menuitemradio").count(), 3);
        const rect = await menu.boundingBox();
        assert.ok(rect.x >= 0 && rect.x + rect.width <= box.width + 1);
        await page.keyboard.press("Escape");
        await popup.locator(".fold-control").click();
        const player = popup.locator(".fold-demo[open]");
        await player.waitFor();
        await player.locator("input").fill("4");
        assert.equal(await player.locator("input").inputValue(), "4");
        assert.equal(await player.locator("input").getAttribute("max"), "8");
        const frame = await player.boundingBox();
        assert.ok(frame.x >= 0 && frame.y >= 0 && frame.x + frame.width <= box.width + 1 && frame.y + frame.height <= box.height + 1);
        if (lang === "zh-Hans" && size === "xlarge" && theme === "dark") await shot("extension-player");
        await page.keyboard.press("Escape");
        await player.waitFor({ state: "detached" });
      }
    }
  }
  await shot("extension-dark");
  await popup.locator(".priority .row-main").first().click();
  await popup.locator(".preview-copy").waitFor();
  await shot("extension-expanded");
  await popup.locator(".open-mail:visible").click();
  await popup.locator(".author-line").click();
  await popup.locator(".author-details").waitFor();
  await shot("extension-detail");
  await page.keyboard.press("Escape");
  await page.keyboard.press("/");
  await popup.locator(".find-start").waitFor();
  await shot("extension-search");
  await page.keyboard.press("Escape");
  await popup.locator(".head-actions > button").nth(1).click();
  await popup.locator(".preference-nav button").last().click();
  await popup.locator(".preference-nav button:last-child[aria-current]").waitFor();
  const footerGap = await popup.locator(".settings-scroll").evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const bottom = el.querySelector(".credits").getBoundingClientRect().bottom;
    return (bounds.bottom - bottom) * el.offsetHeight / bounds.height;
  });
  assert.ok(footerGap >= 0 && footerGap <= 20, "Settings should stop just below the credits");
  await shot("extension-settings");
  await page.keyboard.press("Escape");
  assert.deepEqual(mutations, []);
  await popup.locator(".complete").first().click();
  await waitCount(7);
  const fraction = await popup.locator(".remaining span").evaluateAll(nodes => nodes.reduce((n, el) => n + parseFloat(el.style.width), 0));
  assert.equal(fraction, 87.5);
  await popup.locator(".head-actions .menu-anchor > button").click();
  await popup.getByText("仅将待处理的 7 封标为已读").click();
  await popup.locator("[data-flight=flying]").waitFor();
  const plane = popup.locator(".departing-paper");
  const rect = await plane.boundingBox();
  const bounds = await popup.boundingBox();
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= bounds.width + 1 && rect.y + rect.height <= bounds.height + 1);
  await popup.locator("[data-flight=away]").waitFor();
  await shot("extension-away");
  assert.equal(await popup.locator(".recent-mail").count(), 2);
  assert.equal(mutations.length, 8);
  assert.ok(mutations.every(m => m.removeLabelIds?.includes("UNREAD")));
  await popup.locator(".fold-control").click();
  await plane.waitFor();
  await page.keyboard.press("u");
  await waitCount(7);
  await plane.waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
});

test("long rounds advance on the first action and keep their position through search and detail", async (t) => {
  const { context, worker } = await launchExtension(t);
  const data = fixture();
  delete data.session["lg:spam:" + accounts[1].id];
  data.local["lg:settings"] = { interfaceLanguage: "en", seenHint: true, size: "medium", theme: "light" };
  for (const [i, { id }] of accounts.entries()) {
    const inbox = data.session["lg:inbox:" + id];
    inbox.total = i ? 35 : 15;
    inbox.messages = Array.from({ length: inbox.total }, (_, n) => ({
      ...inbox.messages[n % 5], id: String(n + 1), receivedAt: inbox.updated - n * 60000 - i * 100,
    }));
    data.session["lg:glance:" + id] = { self: [id], sent: { "sender@example.invalid": true },
      starred: {}, labels: {}, marked: {}, marksAt: Date.now() };
  }
  await load(worker, data);
  const page = await context.newPage();
  await page.setViewportSize({ width: 440, height: 596 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("https://gmail.googleapis.com/**", route => route.fulfill({ json: {} }));
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  const paper = popup.locator(".summary canvas.paper");
  await paper.waitFor();
  const scroll = popup.locator(".view-inbox .scroll");
  const top = () => scroll.evaluate(el => el.scrollTop);
  await popup.locator(".priority .row-main").nth(7).click();
  await popup.locator(".open-mail:visible").scrollIntoViewIfNeeded();
  const offset = await top();
  assert.ok(offset > 0);
  await popup.locator(".open-mail:visible").click();
  await popup.locator(".peek").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await top(), offset);
  await page.keyboard.press("/");
  await popup.locator(".find-start").waitFor();
  await page.keyboard.press("Escape");
  await paper.waitFor();
  assert.equal(await top(), offset);

  for (const count of [50, 15]) {
    if (count === 15) await page.keyboard.press("1");
    assert.equal(await popup.locator(".priority").count(), count);
    const before = await paper.evaluate(el => el.toDataURL());
    // The first removal must not affect the upcoming 15-message account.
    await popup.locator(".priority .complete").nth(count === 50 ? 1 : 0).click();
    await page.waitForFunction(n => document.querySelectorAll("#root .priority").length === n - 1, count);
    assert.ok(await paper.evaluate((el, before) => el.toDataURL() !== before, before));
    const fraction = await popup.locator(".remaining span").evaluateAll(nodes => nodes.reduce((n, el) => n + parseFloat(el.style.width), 0));
    assert.ok(Math.abs(fraction - 100 * (count - 1) / count) < 0.001);
  }
});

test("a message keeps its layout at every size, and nothing it points to is loaded", async (t) => {
  const { context, worker } = await launchExtension(t);
  const data = fixture();
  data.session["lg:bodies"].bodies = {};
  await load(worker, data);
  const page = await context.newPage();
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  const columns = ["Region", "Orders", "Revenue", "Returns", "Average basket", "Change since last week"];
  const part = (mimeType, text) => ({ mimeType, body: { data: Buffer.from(text).toString("base64url") } });
  // Apple Mail splits the text around an attachment.
  const payload = { mimeType: "multipart/mixed", parts: [
    part("text/html", `<h1>Weekly numbers</h1><ul><li>Orders are up</li></ul><img src="https://tracker.example/open.png"><div style="background:url(https://tracker.example/b.png)">
      <table border="1"><tr>${columns.map((name) => `<th>${name}</th>`).join("")}</tr><tr>${columns.map((_, i) => `<td>$${i + 1}04,210.00</td>`).join("")}</tr></table></div>`),
    { mimeType: "application/pdf", filename: "report.pdf", body: { size: 2048 } },
    part("text/html", "<blockquote>Settle this first</blockquote><p>See you Monday</p>"),
  ] };
  await page.route("https://gmail.googleapis.com/**", (route) => (new URL(route.request().url()).searchParams.get("format") === "full"
    ? route.fulfill({ json: { threadId: "t", internalDate: "0", payload } }) : route.fulfill({ status: 503, json: {} })));
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  await popup.getByText("home mail 1", { exact: true }).click();
  await popup.getByRole("heading", { name: "Weekly numbers" }).waitFor();
  await popup.getByRole("listitem").filter({ hasText: "Orders are up" }).waitFor();
  await popup.locator("blockquote").getByText("Settle this first").waitFor();
  await popup.getByText("See you Monday", { exact: true }).waitFor();
  await popup.getByText("report.pdf").waitFor();
  for (const [size, zoom] of [["small", 1], ["xlarge", 1.35]]) {
    await worker.evaluate((value) => chrome.storage.local.set({ "lg:settings": value }), { interfaceLanguage: "en", size, seenHint: true });
    await page.locator(`#root .lg[style*="zoom: ${zoom};"]`).waitFor();
    const [body, table] = await popup.evaluate((el) => [".peek-body", ".mail-table"].map((name) => {
      const { scrollWidth, clientWidth } = el.querySelector(name);
      return scrollWidth - clientWidth;
    }));
    assert.equal(body, 0, size + ": the message doesn't scroll sideways");
    assert.ok(table > 0, size + ": a wide table scrolls by itself");
  }
  assert.deepEqual(requests.filter((url) => url.includes("tracker.example")), []);
});

test("attached pictures show at once, and pictures on the sender's site only when asked for", async (t) => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const loaded = [];
  // A real server, since Chrome drops the cookies after an intercepted request reports them.
  const port = await serveHttps(t, "pics.example", (request, response) => {
    loaded.push({ url: request.url, headers: request.headers });
    response.writeHead(200, { "Content-Type": "image/png" }).end(Buffer.from(png, "base64"));
  });
  const { context, worker } = await launchExtension(t, { hosts: [`pics.example 127.0.0.1:${port}`], args: ["--ignore-certificate-errors"] });
  await context.addCookies([{ name: "visitor", value: "1", domain: "pics.example", path: "/", secure: true, sameSite: "None" }]);
  const data = fixture();
  data.session["lg:bodies"].bodies = {};
  await load(worker, data);
  const page = await context.newPage();
  const html = `<p>Here is the plan</p><img src="cid:plan%40x" alt="Floor plan" width="600"><img src="http://pics.example/sale.png" alt="Everything half price" width="1200" height="300">
    <p>See you</p><img src="https://pics.example/open.png" width="1" height="1">`;
  const payload = { mimeType: "multipart/related", parts: [
    { mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } },
    { mimeType: "image/png", filename: "plan.png", headers: [{ name: "Content-ID", value: "<plan@x>" }], body: { size: 70, attachmentId: "plan-1" } },
  ] };
  await page.route("https://gmail.googleapis.com/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/attachments/plan-1")) return route.fulfill({ json: { data: Buffer.from(png, "base64").toString("base64url") } });
    return url.searchParams.get("format") === "full" ? route.fulfill({ json: { threadId: "t", internalDate: "0", payload } }) : route.fulfill({ status: 503, json: {} });
  });
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  await popup.getByText("home mail 1", { exact: true }).click();
  await popup.getByRole("img", { name: "Floor plan" }).waitFor();
  assert.equal(await popup.getByText("plan.png").count(), 0, "a picture in the text is not an attachment too");
  const sale = popup.getByRole("img", { name: "Everything half price" });
  assert.equal(await sale.count(), 0);
  assert.deepEqual(loaded, []);

  await popup.getByRole("button", { name: "Show pictures" }).click();
  await sale.waitFor();
  assert.ok(await sale.evaluate((image) => image.decode().then(() => image.naturalWidth > 0)));
  assert.deepEqual(loaded.map(({ url }) => url), ["/sale.png"], "over HTTPS, without the tracking dot");
  assert.equal(loaded[0].headers.cookie, undefined);
  assert.equal(loaded[0].headers.referer, undefined);
  assert.equal(await popup.locator(".peek-body").evaluate((el) => el.scrollWidth - el.clientWidth), 0, "a wide picture is made to fit");

  await popup.getByRole("button", { name: "Older message" }).click();
  await popup.getByRole("button", { name: "Show pictures" }).waitFor();
  assert.equal(loaded.length, 1, "the next message asks again");
  await worker.evaluate((value) => chrome.storage.local.set({ "lg:settings": value }), { interfaceLanguage: "en", showPictures: true, seenHint: true });
  await sale.waitFor();
  assert.equal(await popup.getByRole("button", { name: "Show pictures" }).count(), 0);
});

test("a sign-in code is copied from its row, and the message's text is read only when the preview lacks it", async (t) => {
  const { context, worker } = await launchExtension(t);
  const data = fixture();
  const { messages } = data.session["lg:inbox:" + accounts[0].id];
  Object.assign(messages[0], { subject: "Your verification code", snippet: "Your code is 482 913. It expires in 10 minutes." });
  Object.assign(messages[1], { subject: "Your sign-in code", snippet: "Hi Alex, use the code below to sign in." });
  Object.assign(messages[2], { subject: "Your login code", snippet: "Your code is 771204", receivedAt: Date.now() - 31 * 60000 });
  data.session["lg:bodies"].bodies = {};
  await load(worker, data);
  const page = await context.newPage();
  const read = [];
  await page.route("https://gmail.googleapis.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("format") !== "full") return route.fulfill({ status: 503, json: {} });
    read.push(url.pathname.split("/").at(-1));
    const html = "<p>Hi Alex,</p><div><b>E7K42M</b></div><p>© 2027 Example, order 77120934</p>";
    return route.fulfill({ json: { threadId: "t", internalDate: "0", payload: { mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } } } });
  });
  await page.goto(new URL("/index.html", worker.url()).href);
  const popup = page.locator("#root .lg");
  const paste = async () => {
    await page.evaluate(() => {
      const field = document.body.appendChild(document.createElement("textarea"));
      field.id = "paste";
      field.focus();
    });
    await page.keyboard.press("ControlOrMeta+v");
    return page.locator("#paste").evaluate((field) => {
      field.remove();
      return field.value;
    });
  };
  for (const code of ["482913", "E7K42M"]) {
    await popup.getByRole("button", { name: "Copy " + code }).click();
    await popup.getByRole("button", { name: "Copied " + code }).waitFor();
    // Pasted into the page: reading the clipboard would need a permission the extension doesn't have.
    assert.equal(await paste(), code);
  }
  assert.equal(await popup.locator(".copy-code").count(), 2, "an expired code has no button");
  assert.equal(await popup.locator(".expanded").count(), 0, "copying doesn't open the message");
  assert.deepEqual(read, ["2"], "only the message whose preview lacks its code is read");
  for (const interfaceLanguage of ["en", "zh-Hans"]) {
    for (const [size, zoom] of [["small", 1], ["xlarge", 1.35]]) {
      for (const theme of ["light", "dark"]) {
        await worker.evaluate((value) => chrome.storage.local.set({ "lg:settings": value }), { interfaceLanguage, size, theme, seenHint: true });
        await page.locator(`#root .lg[data-theme="${theme}"]:lang(${interfaceLanguage})[style*="zoom: ${zoom};"]`).waitFor();
        const fits = await popup.locator(".copy-code").first().evaluate((button) => {
          const row = button.closest(".row");
          const [inner, outer, subject] = [button, row, row.querySelector(".subject")].map((el) => el.getBoundingClientRect());
          return inner.top >= subject.bottom - 1 && inner.bottom <= outer.bottom && inner.right <= outer.right;
        });
        assert.ok(fits, `the button stays in its row: ${interfaceLanguage}, ${size}, ${theme}`);
        if (process.env.FLIGHT_SHOTS) await popup.screenshot({ path: `${process.env.FLIGHT_SHOTS}/code-${interfaceLanguage}-${size}-${theme}.png` });
      }
    }
  }
});
