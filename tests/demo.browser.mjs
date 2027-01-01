import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

async function openDemo(t, build, base) {
  const browser = await chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--hide-scrollbars"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.context().route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(base)) {
      errors.push(url.href);
      return route.abort();
    }
    const path = url.pathname.slice(new URL(base).pathname.length) || "index.html";
    return route.fulfill({ path: fileURLToPath(new URL(`../dist/${build}/${path}`, import.meta.url)) });
  });
  await page.goto(base);
  return { page, errors };
}

test("the Pages artifact runs under a subpath without extension files or provider SDKs", async t => {
  const files = await readdir(new URL("../dist/demo/", import.meta.url), { recursive: true });
  assert.deepEqual(files.filter(file => /^(boot\.js|manifest\.json|mail-audio\.|assets[\\/](openai|anthropic)-)/.test(file)), []);
  const { page, errors } = await openDemo(t, "demo", "https://sample.invalid/letterglance/");
  await page.locator(".priority").nth(2).waitFor();
  assert.equal(await page.locator(".verdict strong").innerText(), "3");
  await page.locator(".complete").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".priority").length === 2);
  assert.deepEqual(errors, []);
});

test("Flight demo runs sample rounds in the shared popup without contacting Gmail", async t => {
  const { page, errors } = await openDemo(t, "client", "https://sample.invalid/");
  const shot = async name => {
    if (!process.env.FLIGHT_SHOTS) return;
    await page.waitForTimeout(380);
    await page.screenshot({ path: process.env.FLIGHT_SHOTS + "/web-" + name + ".png" });
  };
  const select = n => page.locator(".count-select").getByRole("button", { name: String(n), exact: true }).click();
  const expectCount = async n => {
    await page.waitForFunction(count => document.querySelectorAll(".priority").length === count, n);
    if (n) assert.equal(await page.locator(".verdict strong").innerText(), String(n));
    else await page.locator(".summary.finished").waitFor();
  };
  await expectCount(3);
  await shot("desktop");
  for (const n of [5, 15, 50, 0, 1]) {
    await select(n);
    await expectCount(n);
    if (n === 0) {
      const others = page.locator(".others-row");
      const layout = () => page.locator(".view-inbox .scroll").evaluate(el => {
        const { x, width } = el.getBoundingClientRect();
        const offsets = [".paper", ".verdict", ".others-row"].map(selector => {
          const box = el.querySelector(selector).getBoundingClientRect();
          return box.x + box.width / 2 - (x + width / 2);
        });
        return { overflows: el.scrollHeight > el.clientHeight, width: el.clientWidth, offsets };
      });
      const closed = await layout();
      assert.equal(closed.overflows, false);
      assert.ok(closed.offsets.every(offset => Math.abs(offset) < 0.5));
      await others.click();
      assert.deepEqual(await layout(), { ...closed, overflows: true });
      await others.click();
      assert.deepEqual(await layout(), closed);
    }
  }
  await page.locator(".complete").click();
  await page.locator("[data-flight=away]").waitFor();
  await expectCount(0);
  await page.locator(".dock").getByRole("button", { name: "模拟来信" }).click();
  await expectCount(1);
  await page.locator(".status-link").click();
  await page.locator(".sample-notice").waitFor();
  await page.keyboard.press("g");
  assert.equal(page.context().pages().length, 1);

  for (const [width, height, size, lang, theme] of [[375, 780, "small", "zh-Hans", "light"], [390, 844, "xlarge", "en", "dark"],
    [1280, 800, "small", "en", "dark"], [1280, 800, "xlarge", "zh-Hans", "light"]]) {
    await page.setViewportSize({ width, height });
    if (await page.locator("html").getAttribute("lang") !== lang) await page.locator(".tools button").first().click();
    if (await page.locator(".lg").getAttribute("data-theme") !== theme) await page.locator(".tools button").nth(1).click();
    await page.locator(".tools button").last().click();
    const options = page.locator(".preferences[open]");
    assert.equal(await options.locator(".scenes button").count(), 8);
    await options.locator(".segments button").nth(size === "small" ? 0 : 3).click();
    await page.keyboard.press("Escape");
    await select(15);
    await expectCount(15);
    assert.equal(await page.locator(".stage-popup").getAttribute("data-size"), size);
    assert.equal(await page.locator(".lg").getAttribute("data-theme"), theme);
    assert.equal(await page.locator("html").getAttribute("lang"), lang);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await shot(width + "-" + size);
    // Fresh text, check circle and hover actions share one surface, even during the arrival animation.
    await page.locator(".dock > button").nth(1).click();
    await expectCount(16);
    // By place, not by class: the row stops being fresh once it moves from under the pointer, as it can while it expands.
    const fresh = page.locator(".priority").first();
    assert.match(await fresh.getAttribute("class"), /is-fresh/);
    const text = fresh.locator(".row-main");
    assert.equal(await text.getAttribute("aria-description"), lang === "zh-Hans" ? "新邮件" : "New message");
    assert.equal(await fresh.locator(".new-tag").count(), 0);
    const clear = el => getComputedStyle(el).backgroundColor === "rgba(0, 0, 0, 0)" && getComputedStyle(el).animationName === "none";
    assert.ok(await text.evaluate(clear));
    await text.hover();
    assert.ok(await text.evaluate(clear));
    assert.ok(await fresh.locator(".row-actions").evaluate(clear));
    await text.click();
    await fresh.locator(".preview-copy").waitFor();
    assert.ok(await text.evaluate(clear));
    await select(15);
    await page.locator(".dock > button").last().click();
    const slider = page.getByRole("slider");
    await slider.fill("6");
    assert.equal(await slider.getAttribute("max"), "15");
    await shot("fold-" + width);
    await page.keyboard.press("Escape");
    await expectCount(15);
  }
  const scene = async label => {
    await page.locator(".tools button").last().click();
    await page.locator(".scenes").getByRole("button", { name: label, exact: true }).click();
  };
  await scene("离线");
  await page.locator(".banner").waitFor();
  assert.equal(await page.locator(".dock > button").nth(1).isDisabled(), true);
  await scene("登录失败");
  await page.locator(".login .banner-error").waitFor();
  await scene("普通收件箱");
  await page.locator(".head-actions > button").nth(1).click();
  // A long name must not trigger quick switching or move the right edge on expansion.
  await page.locator(".account-name").first().click();
  const name = page.locator(".account-name-input").first();
  await name.fill("设计评审研发团队通信部门和很长的名字超长账号名称");
  await name.blur();
  await page.keyboard.press("Escape");
  await page.keyboard.press("1");
  const picker = page.locator(".account-picker");
  const edge = await picker.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished));
    return el.getBoundingClientRect().right;
  });
  const box = await picker.boundingBox();
  await page.mouse.move(edge - 1, box.y + box.height / 2);
  await page.waitForTimeout(250);
  assert.equal(await picker.locator(".account-quick").count(), 0);
  await picker.locator(".account-dot-target").hover();
  await picker.locator(".account-quick").waitFor();
  const widths = await picker.evaluate(async el => {
    const samples = [];
    do {
      await new Promise(resolve => requestAnimationFrame(resolve));
      samples.push(el.getBoundingClientRect().right);
    } while (el.getAnimations({ subtree: true }).length);
    return samples;
  });
  assert.ok(widths.every(right => Math.abs(right - edge) < 1), "Account picker edge moved under the pointer");
  await page.locator(".head-actions > button").nth(1).click();
  for (let i = 0; i < 3; i++) {
    await page.locator(".account-more button").last().click();
    await page.locator(".menu-danger").click();
    await page.locator(".confirm .danger-btn").click();
  }
  await page.locator(".login-connect").waitFor();
  await page.locator(".wordmark").click();
  await page.locator(".reopen").click();
  await page.locator(".login-connect").waitFor();
  assert.deepEqual(errors, []);
});

test("copying a code and unsubscribing can be tried in the demo, and nothing leaves it", async t => {
  const { page, errors } = await openDemo(t, "demo", "https://sample.invalid/letterglance/");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator(".priority").filter({ hasText: "Verify your email" }).getByRole("button", { name: /915492/ }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "915492");
  await page.locator(".others-row").click();
  for (const [subject, target] of [["This week's harvest box", "greenleaf.farm"], ["20% off gift boxes this week", "leave@paperandpine.example"]]) {
    await page.locator(".row").filter({ hasText: subject }).locator(".row-main").click();
    await page.locator("button.peek-unsub").click();
    const sheet = page.getByRole("dialog").filter({ hasText: target });
    await sheet.locator(".primary-btn").click();
    await page.locator("span.peek-unsub").waitFor();
    await page.keyboard.press("Escape");
  }
  assert.deepEqual(errors, []);
});

test("replying to everyone can be tried in the demo, and nothing leaves it", async t => {
  const { page, errors } = await openDemo(t, "demo", "https://sample.invalid/letterglance/");
  await page.locator(".row-main").filter({ hasText: "Design review moved" }).click();
  await page.locator(".open-mail:visible").click();
  await page.keyboard.press("Shift+A");
  const composer = page.locator(".composer");
  assert.deepEqual(await composer.locator(".composer-person").allInnerTexts(), ["Priya Natarajan", "Marcus Webb", "Dana Okafor"]);
  await composer.locator("textarea").fill("Thursday works");
  await composer.locator("[type=submit]").click();
  await page.getByText("正在发送给 3 人…").waitFor();
  assert.deepEqual(errors, []);
});

test("deleting and undoing can be tried in the demo, in the list and in the message view", async t => {
  const { page, errors } = await openDemo(t, "demo", "https://sample.invalid/letterglance/");
  const shot = async name => process.env.FLIGHT_SHOTS && page.locator(".lg").first().screenshot({ path: `${process.env.FLIGHT_SHOTS}/demo-${name}.png` });
  const lang = await page.locator("html").getAttribute("lang");
  const remove = { name: lang === "zh-Hans" ? "删除" : "Delete", exact: true };
  const undo = page.locator(".status").getByRole("button", { name: lang === "zh-Hans" ? "撤消" : "Undo" });
  const rows = page.locator(".priority");
  await rows.nth(2).waitFor();
  const subject = await rows.nth(1).locator(".subject").innerText();
  const row = rows.filter({ hasText: subject });
  await row.hover();
  await page.waitForTimeout(150);
  const overlap = await row.evaluate(el => el.querySelector(".row-actions").getBoundingClientRect().left < el.querySelector(".sender").getBoundingClientRect().left);
  assert.equal(overlap, false);
  await shot("hover");
  await row.getByRole("button", remove).click();
  await row.waitFor({ state: "detached" });
  await shot("deleted");
  await undo.click();
  await row.locator(".row-main").click();
  await row.locator(".open-mail").click();
  await page.locator(".bar").getByRole("button", remove).click();
  await page.locator(".peek-subject").filter({ hasNotText: subject }).waitFor();
  await page.keyboard.press("Escape");
  await row.waitFor({ state: "detached" });
  await undo.click();
  await row.waitFor();
  assert.deepEqual(errors, []);
});
