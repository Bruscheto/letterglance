import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMPTY_GLANCE, firstName, isSettled, needsYou, othersText, pendingLookups, reasonText, unseenNeeds, verdictText,
} from "../../src/shared/glance.ts";
import type { GlanceContext, Message } from "../../src/shared/types.ts";

globalThis.chrome = {
  runtime: { getURL: (path: string) => path },
  identity: { getRedirectURL: () => "", getAuthToken: async () => ({ token: "t" }) },
} as unknown as typeof chrome;
const { parseAddresses } = await import("../../src/gmail/client.ts");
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
  assert.equal(verdictText(0), "Nothing needs you.");
  assert.equal(verdictText(1), "1 needs you.");
  assert.equal(verdictText(3), "3 need you.");
  assert.equal(othersText(1), "1 other can wait");
  assert.equal(othersText(28), "28 others can wait");
  assert.equal(reasonText("correspondent", { name: "Dana Okafor", email: "d@x.com" }), "You've written to Dana before");
  assert.equal(reasonText("always", { name: "Stripe", email: "receipts@stripe.com" }), "You asked to always see Stripe");
  assert.equal(reasonText("starred", { name: "Sam Lee", email: "s@x.com" }), "You starred Sam's mail before");
  assert.equal(reasonText("important", { name: "Sam", email: "s@x.com" }), "Gmail marked this important");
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
