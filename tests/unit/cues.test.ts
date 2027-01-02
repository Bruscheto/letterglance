import assert from "node:assert/strict";
import { test } from "node:test";
import { CODE_LIFE_MS, codeIn, cueIn, hasCode } from "../../src/shared/cues.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const mail = (subject: string, snippet = "", bulk = false) => ({ subject, snippet, bulk, receivedAt: 0 });
const cue = (subject: string, snippet = "", age = MINUTE, bulk = false) => cueIn(mail(subject, snippet, bulk), age);

test("sign-in codes count, in English and Chinese", () => {
  const codes: [string, string][] = [
    ["Your verification code", "Your code is 482913. It expires in 10 minutes."],
    ["482 913 is your login code", ""],
    ["Your one-time password", "Use 88213 to sign in."],
    ["Fieldnote confirmation code", "Your confirmation code is: 12766 Enter this code in your browser"],
    ["Create your account", "Your temporary PIN is below. Go to the log-in page to continue."],
    ["Confirm your email", "Click below or enter this 6-digit code on the page where you signed up: 482913"],
    ["Your application PIN", "Thank you for creating an account. Your PIN is: 482913775"],
    ["您的验证码", "验证码 482913，10 分钟内有效。"],
    ["登录提醒", "动态密码：7731，请勿告诉他人"],
    ["安全码 5521", "请在 5 分钟内输入"],
    ["Fieldnote Account", "Your Fieldnote Account Code is: 482913. Don't share it with anyone."],
    ["Access from a new computer", "Here is the Steam Guard code you need to login to account alex: F7K2M"],
  ];
  for (const [subject, snippet] of codes) assert.equal(cue(subject, snippet), "code", subject);
});

test("a code stops counting when it says so, or after half an hour", () => {
  const ten = ["Your verification code", "Your code is 482913. It expires in 10 minutes."] as const;
  assert.equal(cue(...ten, 9 * MINUTE), "code");
  assert.equal(cue(...ten, 11 * MINUTE), null);
  assert.equal(cue("您的验证码", "验证码 482913，2 小时内有效", 90 * MINUTE), "code");
  assert.equal(cue("Your verification code", "482913", CODE_LIFE_MS - 1), "code");
  assert.equal(cue("Your verification code", "482913", CODE_LIFE_MS), null);
});

test("an expired code is still recognized, so it is never sent to a provider", () => {
  assert.equal(hasCode(mail("Your verification code", "482913 expires in 10 minutes")), true);
  assert.equal(hasCode(mail("Lunch on Friday?", "Does 12:30 work?")), false);
});

test("codes count in list mail when it shows one", () => {
  for (const [subject, snippet] of [
    ["Your verification code", "Your code is 482913."],
    ["Fieldnote: E7K42M is your verification code", "Enter it to verify your email."],
    ["Your sign-in code", "KQZ-4TR"],
    ["482913 is your confirmation code", "Enter this code to confirm your school. It expires in 10 minutes."],
  ]) assert.equal(cue(subject, snippet, MINUTE, true), "code", subject);
  for (const [subject, snippet] of [
    ["How verification codes get stolen", "This week in security"],
    ["Your access code SAVE20 expires tonight", "20% off everything"],
    ["Your confirmation code is HX7Q2L", "Log in to manage your booking"],
  ]) assert.equal(cue(subject, snippet, MINUTE, true), null, subject);
});

test("other kinds of codes don't count", () => {
  for (const [subject, snippet] of [
    ["Your booking", "Your confirmation code is HX7Q2L. See you at the gate."],
    ["20% off this weekend", "Use promo code SPRING at checkout"],
    ["Code review for the parser", "Can you look at the code before Monday?"],
    ["New building access", "The front door code changes next week"],
    ["Pin your favourites", "Pin 2026 goals to the top of your board"],
  ]) assert.equal(cue(subject, snippet), null, subject);
});

test("something to confirm counts until its link runs out, but not in list mail", () => {
  assert.equal(cue("Verify your email", "Verify your email address to finish setting up."), "action");
  assert.equal(cue("Welcome", "Please confirm your account to continue"), "action");
  assert.equal(cue("Reminder", "Your invitation expires in 3 days", HOUR), "action");
  assert.equal(cue("Reminder", "Your invitation expires in 3 days", 73 * HOUR), null);
  assert.equal(cue("Action required: your term bill is available"), "action");
  assert.equal(cue("请验证您的邮箱", "点击链接完成验证"), "action");
  assert.equal(cue("Verify your email", "Verify your email address", MINUTE, true), null);
  assert.equal(cue("Weekly update", "No action required this week"), null, "only a subject can ask for action");
});

test("a sign-in link counts for as long as a code does", () => {
  for (const [subject, snippet] of [
    ["Sign in to Fieldnote", "Secure link to log in to Fieldnote. Click the link to sign in"],
    ["Your magic link", "Tap the button below"],
    ["登录 Fieldnote", "点击下方链接即可登录"],
  ]) {
    assert.equal(cue(subject, snippet), "action", subject);
    assert.equal(cue(subject, snippet, CODE_LIFE_MS), null, subject);
    assert.equal(cue(subject, snippet, MINUTE, true), null, subject);
  }
  assert.equal(cue("Your statement is ready", "Use the link below to log in and view it"), null);
  assert.equal(cue("New sign-in to your account", "If this wasn't you, use this link to sign in and review"), null);
});

test("an unfinished sign-up or change counts", () => {
  assert.equal(cue("One more step", "Finish changing your email to keep using Fieldnote."), "action");
  assert.equal(cue("Fieldnote sign-up", "Someone tried to create an account for you. Was it you?"), "action");
});

test("the code to copy comes out ready to paste", () => {
  for (const [text, code] of [
    ["Your verification code\nYour code is 482913. It expires in 10 minutes.", "482913"],
    ["482 913 is your login code", "482913"],
    ["G-482913 is your Google verification code.", "482913"],
    ["Your one-time password\nUse 88213 to sign in.", "88213"],
    ["Fieldnote confirmation code\nYour confirmation code is: 12766 Enter this code in your browser", "12766"],
    ["Confirm your email\nClick below or enter this 6-digit code on the page where you signed up: 482913", "482913"],
    ["Your application PIN\nYour PIN is: 482913775", "482913775"],
    ["Fieldnote: E7K42M is your verification code\nEnter it to verify your email.", "E7K42M"],
    ["Your sign-in code\nKQZ-4TR", "KQZ-4TR"],
    ["您的验证码\n验证码 482913，10 分钟内有效。", "482913"],
    ["您的登录验证码为【482913】，请勿告诉他人", "482913"],
    ["482913是您的验证码", "482913"],
    ["安全码 5521\n请在 5 分钟内输入", "5521"],
    ["Sign in to Fieldnote\nHi Alex,\nHere is the code you asked for.\n482913\nOrder 77120934\n© 2027 Fieldnote, 94107 San Francisco", "482913"],
    ["Access from a new computer\nHere is the Steam Guard code you need to login to account alex: F7K2M", "F7K2M"],
    ["Your Fieldnote Account Code is: 482913. Don't share it with anyone.", "482913"],
    ["Your sign-in code\n4 8 2 9 1 3\nIt expires soon.", "482913"],
  ]) assert.equal(codeIn(text), code, text);
});

test("no code is offered when none or several fit", () => {
  for (const text of [
    "Your verification code\nHi Alex, use the code below to sign in.",
    "Your code is 482913\nYour code is 551204",
    "Your verification code\nIf you did not request this code call support: 80012345",
    "Your verification code\nFor your account ending 4821. Order #482913. © 2027",
    "Your verification code\nCall 482-913-5521 or pay $1200",
    "Your verification code\nUse promo code SAVE2027 at checkout",
    "Your verification code\nhttps://example.com/482913",
  ]) assert.equal(codeIn(text), null, text);
});
