import assert from "node:assert/strict";
import { test } from "node:test";
import { isInterviewMail, matchSpam, senderTrust, spamNotes, spamToNotify } from "../../src/shared/spam.ts";
import type { SpamCandidate } from "../../src/shared/spam.ts";
import type { SpamMatch } from "../../src/shared/types.ts";

const ME = "alex@school.example";
const google = (rest: string) => ["mx.google.com; " + rest];

test("Gmail's result confirms a sender, also when the domain has no DMARC policy", () => {
  assert.equal(senderTrust(google("dkim=pass header.i=@acme.example; spf=pass (google.com: domain of jo@acme.example designates 1.2.3.4 as permitted sender) smtp.mailfrom=jo@acme.example; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=acme.example"), "jo@acme.example"), "confirmed");
  assert.equal(senderTrust(google("spf=pass (google.com: ok) smtp.mailfrom=jo@acme.example"), "jo@acme.example"), "confirmed");
  assert.equal(senderTrust(google("dkim=pass header.i=@mail.acme.example"), "jo@acme.example"), "confirmed");
});

test("a half-finished setup is not confirmed; failing an enforced policy is a failure", () => {
  const email = "jo@acme.example";
  assert.equal(senderTrust(google("spf=none smtp.mailfrom=jo@acme.example"), email), "unconfirmed");
  assert.equal(senderTrust(google("dkim=pass header.i=@acme.host.example; spf=pass smtp.mailfrom=bounce@mailer.example"), email), "unconfirmed");
  assert.equal(senderTrust(google("spf=pass smtp.mailfrom=jo@acme.example; dmarc=fail (p=NONE sp=NONE dis=NONE) header.from=acme.example"), email), "unconfirmed");
  assert.equal(senderTrust(google("dmarc=fail (p=QUARANTINE sp=QUARANTINE dis=QUARANTINE) header.from=acme.example"), email), "failed");
  assert.equal(senderTrust(google("dmarc=fail (p=NONE sp=REJECT dis=NONE) header.from=acme.example"), email), "unconfirmed");
  assert.equal(senderTrust([], email), "unconfirmed");
});

test("a sender can't vouch for itself", () => {
  const email = "jo@acme.example";
  assert.equal(senderTrust(["mail.evil.example; dmarc=pass header.from=acme.example"], email), "unconfirmed", "another server's word");
  assert.equal(senderTrust([...google("spf=none"), ...google("dmarc=pass header.from=acme.example")], email), "unconfirmed", "a header below Gmail's");
  assert.equal(senderTrust(google('spf=fail (google.com: domain of "x) ; dmarc=pass header.from=acme.example ;"@evil.example does not designate) smtp.mailfrom="x; dmarc=pass header.from=acme.example"@evil.example'), email), "unconfirmed", "an address that looks like a result");
  assert.equal(senderTrust(google("dmarc=pass header.from=evil.example"), email), "unconfirmed", "a pass for another domain");
  assert.equal(senderTrust(google("dkim=pass header.i=@notacme.example"), email), "unconfirmed");
});

test("interview and application mail is recognized in English and Chinese; scams about applications are not", () => {
  const is = (subject: string, snippet = "") => isInterviewMail({ subject, snippet });
  assert.ok(is("Interview on Tuesday?"));
  assert.ok(is("Marketing Intern Assessment"));
  assert.ok(is("Hello", "We'd like to invite you to a short interview."));
  assert.ok(is("Next steps", "Thanks for your application to the design team."));
  assert.ok(is("面试时间确认"));
  assert.ok(is("你好", "关于你的申请，社团想约你聊聊"));
  assert.ok(!is("Your application has been approved", "Get $5,000 today"));
  assert.ok(!is("Risk assessment report"));
  assert.ok(!is("Lunch?"));
});

const candidate = (patch: Partial<SpamCandidate> = {}): SpamCandidate => ({
  from: { name: "Robotics Club", email: "hello@club.example" }, to: [ME], subject: "Interview on Tuesday?", snippet: "", automated: false, bulk: false,
  authResults: [], ...patch,
});
const stranger = { self: [ME], never: [], contact: false };

test("a badly set up club is shown with both doubts", () => {
  const match = matchSpam(candidate(), stranger);
  assert.deepEqual(match, { reason: "interview", trust: "unconfirmed" });
  assert.deepEqual(match && spamNotes(match), ["stranger", "unconfirmed"]);
});

test("bulk and automated mail, mail not sent to the user and unrelated strangers are left out", () => {
  assert.equal(matchSpam(candidate({ bulk: true }), stranger), null);
  assert.equal(matchSpam(candidate({ automated: true }), stranger), null);
  assert.equal(matchSpam(candidate({ to: ["list@school.example"] }), stranger), null);
  assert.equal(matchSpam(candidate({ subject: "Investment offer" }), stranger), null);
  assert.equal(matchSpam(candidate({ from: { name: "Me", email: ME } }), stranger), null);
});

test("a contact matches whatever they write, unless the user said they don't need them", () => {
  const note = candidate({ subject: "Lunch?" });
  assert.deepEqual(matchSpam(note, { ...stranger, contact: true }), { reason: "contact", trust: "unconfirmed" });
  assert.equal(matchSpam(note, { ...stranger, contact: true, never: ["hello@club.example"] }), null);
});

test("mail that fails its domain's policy shows only with a contact's address", () => {
  const forged = candidate({ authResults: google("dmarc=fail (p=REJECT dis=QUARANTINE) header.from=club.example") });
  assert.equal(matchSpam(forged, stranger), null);
  assert.deepEqual(matchSpam(forged, { ...stranger, contact: true }), { reason: "contact", trust: "failed" });
});

test("one stranger a day notifies, the newest first; older mail never does", () => {
  const at = (id: string, receivedAt: number, patch: Partial<SpamMatch> = {}): SpamMatch =>
    ({ id, accountId: ME, from: { name: id, email: id + "@x.example" }, subject: "", receivedAt, reason: "interview", trust: "unconfirmed", ...patch });
  const matches = [at("old", 5), at("a", 20), at("b", 30), at("contact", 15, { reason: "contact" }), at("forged", 40, { reason: "contact", trust: "failed" })];
  const now = 10 * 86_400_000;
  const ids = (seen: Parameters<typeof spamToNotify>[1]) => spamToNotify(matches, seen, now).map((m) => m.id);
  assert.deepEqual(ids(undefined), []);
  assert.deepEqual(ids({ newest: 10 }), ["b", "contact"]);
  assert.deepEqual(ids({ newest: 10, strangerAt: now - 3_600_000 }), ["contact"]);
  assert.deepEqual(ids({ newest: 10, strangerAt: now - 86_400_000 }), ["b", "contact"]);
});
