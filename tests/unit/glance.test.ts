import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMPTY_GLANCE, MAIL_KINDS, firstName, isJudgeable, isPromotion, isSettled, mailbox, needsYou, othersText, pendingLookups, reasonText, shouldNotify, unseenNeeds, verdictText,
  withJudgement,
} from "../../src/shared/glance.ts";
import { ENGLISH } from "../../src/i18n/index.ts";
import type { Judgement } from "../../src/shared/glance.ts";
import type { GlanceContext, Message } from "../../src/shared/types.ts";

globalThis.chrome = {
  runtime: { getURL: (path: string) => path },
  identity: { getRedirectURL: () => "" },
} as unknown as typeof chrome;
const { isAutoReply, isAutomated, parseAddresses } = await import("../../src/gmail/client.ts");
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

const code = (patch: Partial<Message> = {}) => mail("no-reply@fieldnote.example", {
  subject: "Your verification code", snippet: "482913 expires in 10 minutes", automated: true, filed: true, to: ["hidden@x.com"], ...patch,
});

test("a code needs the user whoever sent it, until it expires or they say otherwise", () => {
  assert.deepEqual(needsYou(code(), context(), 60_000), { needs: true, reason: "code" });
  assert.equal(needsYou(code(), context(), 11 * 60_000).needs, false);
  assert.equal(needsYou(code({ unread: false }), context(), 60_000).needs, false);
  assert.equal(needsYou(code(), context({ never: ["no-reply@fieldnote.example"] }), 60_000).needs, false);
  assert.equal(shouldNotify(code(), "needs", context(), 60_000), true, "it notifies at once");
});

test("something to confirm needs the user even from an automated sender", () => {
  const verify = mail("no-reply@fieldnote.example", { subject: "Verify your account", automated: true, filed: true });
  assert.deepEqual(needsYou(verify, context(), 0), { needs: true, reason: "action" });
});

test("a reply in the inbox needs the user, unless a machine sent it", () => {
  const reply = mail("new@x.com", { reply: true });
  assert.deepEqual(needsYou(reply, context()), { needs: true, reason: "reply" });
  assert.equal(needsYou({ ...reply, filed: true }, context()).needs, false, "ticket systems thread their notices");
  const away = { ...reply, autoReply: true, important: true };
  assert.equal(needsYou(away, context({ sent: { "new@x.com": true } })).needs, false);
  assert.deepEqual(pendingLookups([away], context()), { sent: [], starred: [] });
});

test("automatic replies are told apart from notifications", () => {
  assert.equal(isAutoReply("auto-replied", "Re: Lunch"), true);
  assert.equal(isAutoReply("auto-generated", "Your verification code"), false);
  assert.equal(isAutoReply("", "Automatic reply: Lunch"), true);
  assert.equal(isAutoReply("", "自动回复：午饭"), true);
  assert.equal(isAutoReply("", "Re: automatic reply settings"), false);
});

const yes: Judgement = { kind: "change", ask: "Says class is on Zoom today" };
const no: Judgement = { kind: "other" };

test("Assist can add any message and drop one that only Gmail's importance mark put forward", () => {
  const notice = mail("courses@school.example", { automated: true, filed: true });
  assert.deepEqual(withJudgement(notice, context(), 0, yes), { needs: true, reason: "change" });
  assert.equal(withJudgement(notice, context(), 0, undefined).needs, false, "without a judgement the local rule decides");
  const important = mail("new@x.com", { important: true });
  assert.equal(withJudgement(important, context(), 0, no).needs, false);
  assert.deepEqual(withJudgement(important, context(), 0, yes), { needs: true, reason: "important" }, "the local reason is the one the user can check");
});

test("Assist can't hide people the user knows, replies, codes or things to confirm, nor bring back a sender they dismissed", () => {
  const dana = mail("dana@lumen.studio");
  assert.equal(withJudgement(dana, context({ sent: { "dana@lumen.studio": true } }), 0, no).needs, true);
  assert.equal(withJudgement(dana, context({ starred: { "dana@lumen.studio": true } }), 0, no).needs, true);
  assert.equal(withJudgement(dana, context({ always: ["dana@lumen.studio"] }), 0, no).needs, true);
  assert.equal(withJudgement({ ...dana, reply: true }, context(), 0, no).needs, true);
  assert.equal(withJudgement(code(), context(), 60_000, no).needs, true);
  assert.equal(withJudgement({ ...dana, subject: "Verify your account" }, context(), 0, no).needs, true);
  assert.equal(withJudgement(dana, context({ never: ["dana@lumen.studio"] }), 0, yes).needs, false);
  assert.equal(withJudgement({ ...dana, unread: false }, context(), 0, yes).needs, false);
});

test("Assist can drop an office's announcement, but not its replies, nor what a known person sends", () => {
  const known = context({ sent: { "admissions@school.example": true } });
  const notice = mail("admissions@school.example", { filed: true });
  assert.equal(withJudgement(notice, known, 0, { kind: "done" }).needs, false);
  assert.equal(withJudgement(notice, known, 0, no).needs, false);
  assert.deepEqual(withJudgement(notice, known, 0, { kind: "todo" }), { needs: true, reason: "correspondent" });
  assert.equal(withJudgement(notice, known, 0, undefined).needs, true, "without a judgement the local rule decides");
  assert.equal(withJudgement({ ...notice, reply: true }, known, 0, no).needs, true, "an answer to the user");
  assert.equal(withJudgement({ ...notice, filed: false }, known, 0, no).needs, true, "Gmail kept it in Primary");
  assert.equal(withJudgement({ ...notice, subject: "Verify your account" }, context(), 0, no).needs, true, "something to confirm");
  assert.equal(withJudgement(notice, context({ starred: { "admissions@school.example": true } }), 0, no).needs, true, "starred");
});

test("a confirmation stays visible even when another rule would let Assist demote it", () => {
  const verify = mail("office@school.example", { subject: "Verify your account" });
  assert.equal(withJudgement({ ...verify, important: true }, context(), 0, no).needs, true);
  const known = context({ sent: { "office@school.example": true } });
  assert.equal(withJudgement({ ...verify, filed: true }, known, 0, no).needs, true);
});

test("codes, dismissed senders, automatic replies and the user's own mail are never offered to Assist", () => {
  assert.equal(isJudgeable(mail("dana@lumen.studio"), context()), true);
  assert.equal(isJudgeable(mail("news@shop.com", { bulk: true, filed: true }), context()), true);
  assert.equal(isJudgeable(code(), context()), false, "also long after it expired");
  assert.equal(isJudgeable(mail("dana@lumen.studio"), context({ never: ["dana@lumen.studio"] })), false);
  assert.equal(isJudgeable(mail("dana@lumen.studio", { autoReply: true }), context()), false);
  assert.equal(isJudgeable(mail(ME), context()), false);
  assert.equal(isJudgeable(mail("dana@lumen.studio", { unread: false }), context()), false);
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
  assert.equal(verdictText(ENGLISH, 0, true), "Nothing needs you.");
  assert.equal(verdictText(ENGLISH, 0, false), "Nothing clearly needs you.");
  assert.equal(verdictText(ENGLISH, 1, false), "1 needs you.");
  assert.equal(verdictText(ENGLISH, 3, true), "3 need you.");
  assert.equal(othersText(ENGLISH, 1, true), "1 other can wait");
  assert.equal(othersText(ENGLISH, 28, true), "28 others can wait");
  assert.equal(othersText(ENGLISH, 1, false), "1 other unread message");
  assert.equal(othersText(ENGLISH, 28, false), "28 other unread messages");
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

test("the kind alone decides: the same kind always ends the same way", () => {
  const notice = mail("courses@school.example", { automated: true, filed: true });
  const reasons = MAIL_KINDS.flatMap((kind) => withJudgement(notice, context(), 0, { kind }).reason ?? []);
  assert.deepEqual(reasons, ["person", "todo", "change", "result", "risk"]);
  for (const reason of reasons) assert.match(reasonText(ENGLISH, reason, notice.from), /^Assist says /);
});

test("promotions are not worth asking about, unless a person sent one to the user directly", () => {
  assert.equal(isPromotion(mail("news@shop.com", { promotion: true, bulk: true }), context()), true);
  assert.equal(isPromotion(mail("no-reply@shop.com", { promotion: true, automated: true }), context()), true);
  assert.equal(isPromotion(mail("dana@lumen.studio", { promotion: true }), context()), false);
  assert.equal(isPromotion(mail("news@shop.com", { bulk: true, filed: true }), context()), false);
});
