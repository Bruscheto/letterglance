import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMPTY_GLANCE, firstName, isSettled, mailbox, needsYou, othersText, pendingLookups, reasonText, shouldNotify, unseenNeeds, verdictText,
} from "../../src/shared/glance.ts";
import { ENGLISH } from "../../src/i18n/index.ts";
import type { GlanceContext, Message } from "../../src/shared/types.ts";

globalThis.chrome = {
  runtime: { getURL: (path: string) => path },
  identity: { getRedirectURL: () => "" },
} as unknown as typeof chrome;
const { isAutomated, parseAddresses } = await import("../../src/gmail/client.ts");
const { contextFrom, emptyCache, markOf, withMark } = await import("../../src/gmail/glance.ts");

const ME = "alex@lumen.studio";

function mail(email: string, patch: Partial<Message> = {}): Message {
  return {
    id: email, accountId: "work", receivedAt: 0, subject: "Hi", snippet: "", unread: true,
    from: { name: "Dana Okafor", email }, to: [ME], ...patch,
  };
}

const context = (patch: Partial<GlanceContext> = {}): GlanceContext => ({ ...EMPTY_GLANCE, self: [ME], ...patch });

test("a person who wrote to the user directly, and whom the user wrote to, needs them", () => {
  const known = context({ sent: { "dana@lumen.studio": true } });
  assert.deepEqual(needsYou(mail("dana@lumen.studio"), known), { needs: true, reason: "correspondent" });
  assert.deepEqual(needsYou(mail("Dana@Lumen.Studio"), known), { needs: true, reason: "correspondent" }, "addresses ignore case");
});

test("Cc, list mail, bulk mail, automated senders and read mail can wait", () => {
  const known = context({ sent: { "dana@lumen.studio": true } });
  assert.equal(needsYou(mail("dana@lumen.studio", { to: ["team@lumen.studio"] }), known).needs, false);
  assert.equal(needsYou(mail("dana@lumen.studio", { bulk: true }), known).needs, false);
  assert.equal(needsYou(mail("dana@lumen.studio", { automated: true }), known).needs, false);
  assert.equal(needsYou(mail("dana@lumen.studio", { unread: false }), known).needs, false);
  assert.equal(needsYou(mail(ME), context({ sent: { [ME]: true } })).needs, false, "mail from yourself");
});

test("mail Gmail filed under Updates or Forums still needs the user when they know the sender, and only then", () => {
  const reply = mail("dana@lumen.studio", { filed: true });
  assert.deepEqual(needsYou(reply, context({ sent: { "dana@lumen.studio": true } })), { needs: true, reason: "correspondent" });
  assert.deepEqual(needsYou(reply, context({ sent: { "dana@lumen.studio": false }, starred: { "dana@lumen.studio": true } })), { needs: true, reason: "starred" });
  const stranger = context({ sent: { "dana@lumen.studio": false }, starred: { "dana@lumen.studio": false } });
  assert.equal(needsYou({ ...reply, important: true }, stranger).needs, false, "Gmail marks receipts in Updates important too");
  assert.equal(shouldNotify(reply, "needs", context()), false, "a failed lookup does not let every update through");
  assert.equal(shouldNotify(mail("dana@lumen.studio"), "needs", context()), true);
});

test("a stranger needs the user only if starred before or marked important", () => {
  assert.equal(needsYou(mail("new@x.com"), context({ sent: { "new@x.com": false } })).needs, false);
  assert.deepEqual(needsYou(mail("new@x.com", { important: true }), context()), { needs: true, reason: "important" });
  assert.deepEqual(needsYou(mail("new@x.com"), context({ sent: { "new@x.com": false }, starred: { "new@x.com": true } })),
    { needs: true, reason: "starred" });
});

test("the user's own choices come before every rule", () => {
  const never = context({ sent: { "dana@lumen.studio": true }, never: ["dana@lumen.studio"] });
  assert.equal(needsYou(mail("dana@lumen.studio", { important: true }), never).needs, false);
  const always = context({ always: ["orders@shop.com"] });
  assert.deepEqual(needsYou(mail("orders@shop.com", { automated: true, to: ["list@shop.com"] }), always), { needs: true, reason: "always" });
});

test("only direct mail from people waits on a lookup, and starred is checked only after sent says no", () => {
  const messages = [mail("a@x.com"), mail("b@x.com"), mail("bot@x.com", { automated: true }), mail("c@x.com", { to: ["list@x.com"] })];
  assert.deepEqual(pendingLookups(messages, context()), { sent: ["a@x.com", "b@x.com"], starred: [] });
  const half = context({ sent: { "a@x.com": true, "b@x.com": false } });
  assert.deepEqual(pendingLookups(messages, half), { sent: [], starred: ["b@x.com"] });
  assert.equal(isSettled(messages, half), false);
  assert.equal(isSettled(messages, context({ sent: { "a@x.com": true, "b@x.com": false }, starred: { "b@x.com": false } })), true);
});

test("the badge leaves out needs-you mail already seen", () => {
  const known = context({ sent: { "a@x.com": true, "b@x.com": true } });
  assert.deepEqual(unseenNeeds([mail("a@x.com"), mail("b@x.com")], known, ["a@x.com"]).map((m) => m.id), ["b@x.com"]);
});

test("verdict, others and reason copy", () => {
  assert.equal(verdictText(ENGLISH, 0), "Nothing needs you.");
  assert.equal(verdictText(ENGLISH, 1), "1 needs you.");
  assert.equal(verdictText(ENGLISH, 3), "3 need you.");
  assert.equal(othersText(ENGLISH, 1), "1 other can wait");
  assert.equal(othersText(ENGLISH, 28), "28 others can wait");
  assert.equal(reasonText(ENGLISH, "correspondent", { name: "Dana Okafor", email: "d@x.com" }), "You've written to Dana before");
  assert.equal(reasonText(ENGLISH, "always", { name: "Stripe", email: "receipts@stripe.com" }), "You asked to always see Stripe");
  assert.equal(reasonText(ENGLISH, "starred", { name: "Sam Lee", email: "s@x.com" }), "You starred Sam's mail before");
  assert.equal(reasonText(ENGLISH, "important", { name: "Sam", email: "s@x.com" }), "Gmail marked this important");
  assert.equal(firstName({ name: "lee@x.com", email: "lee@x.com" }), "lee");
});

test("To headers become lowercased addresses", () => {
  assert.deepEqual(parseAddresses('"Okafor, Dana" <Dana@Lumen.Studio>, team@lumen.studio'), ["dana@lumen.studio", "team@lumen.studio"]);
  assert.deepEqual(parseAddresses(""), []);
});

test("a sender choice replaces the other one and can be cleared", () => {
  const dana = { name: "Dana", email: "dana@x.com" };
  const never = withMark(emptyCache(), dana, "never", "m1");
  assert.equal(markOf(never, dana), "never");
  const always = withMark(never, dana, "always", "m2");
  assert.deepEqual(contextFrom(always).always, ["dana@x.com"]);
  assert.deepEqual(contextFrom(always).never, []);
  assert.equal(markOf(withMark(always, dana, null), dana), null);
});

test("notifications follow the setting, and Needs you uses the glance rule with the sender choices", () => {
  const known = context({ sent: { "dana@lumen.studio": true, "lee@gmail.com": false }, starred: { "lee@gmail.com": false } });
  const dana = mail("dana@lumen.studio");
  const stranger = mail("lee@gmail.com");
  const receipt = mail("orders@shop.com", { automated: true });
  assert.deepEqual([dana, stranger, receipt].map((m) => shouldNotify(m, "needs", known)), [true, false, false]);
  assert.deepEqual([dana, stranger, receipt].map((m) => shouldNotify(m, "people", known)), [true, true, false]);
  assert.deepEqual([dana, stranger, receipt].map((m) => shouldNotify(m, "all", known)), [true, true, true]);
  assert.deepEqual([dana, stranger, receipt].map((m) => shouldNotify(m, "off", known)), [false, false, false]);
  assert.equal(shouldNotify(receipt, "needs", { ...known, always: ["orders@shop.com"] }), true, "Always show");
  assert.equal(shouldNotify(dana, "needs", { ...known, never: ["dana@lumen.studio"] }), false, "Doesn't need me");
});

test("while a sender's history is unknown, Needs you lets direct mail from a person through", () => {
  const unknown = context();
  assert.equal(shouldNotify(mail("lee@gmail.com"), "needs", unknown), true);
  assert.equal(shouldNotify(mail("lee@gmail.com", { to: ["team@lumen.studio"] }), "needs", unknown), false, "not sent to the user");
  assert.equal(shouldNotify(mail("orders@shop.com", { automated: true }), "needs", unknown), false);
});

test("addresses that deliver to the same mailbox compare equal", () => {
  assert.equal(mailbox("Al.Ex+news@googlemail.com"), mailbox("alex@gmail.com"));
  assert.equal(mailbox("alex+news@lumen.studio"), ME);
  assert.notEqual(mailbox("al.ex@lumen.studio"), ME, "dots only mean nothing at Gmail");
  assert.equal(mailbox("not an address"), "not an address");
});

test("every common spelling of a no-reply address is automated", () => {
  for (const user of ["noreply", "no-reply", "no_reply", "no.reply", "donotreply", "do-not-reply", "do_not_reply"]) {
    assert.equal(isAutomated(user + "@x.com"), true, user);
  }
  assert.equal(isAutomated("dana@reply.example"), false);
});
