import assert from "node:assert/strict";
import { test } from "node:test";
import { replyMime } from "../../src/gmail/client.ts";
import { hasOthers, parseAddressList, replyTarget } from "../../src/shared/recipients.ts";
import type { Message } from "../../src/shared/types.ts";

const priya = { name: "Priya", email: "priya@lumen.studio" };
const marcus = { name: "Webb, Marcus", email: "marcus@lumen.studio" };
const dana = { name: "Dana Ökafor", email: "dana@lumen.studio" };
const me = { name: "Alex", email: "Alex@lumen.studio" };
const own = ["alex@lumen.studio", "a.rivera@gmail.com"];
const message: Message = {
  id: "1", accountId: own[0], from: priya, subject: "Review", snippet: "", receivedAt: 0, recipients: [me, marcus, dana],
};
const emails = (people: { email: string }[]) => people.map((p) => p.email);

test("address headers are read with quoted commas, comments, groups and bare addresses", () => {
  assert.deepEqual(parseAddressList('"Webb, Marcus" <marcus@lumen.studio>, dana@lumen.studio (Dana, design),"O\\"Neil" <o@x.com>'),
    [marcus, { name: "dana@lumen.studio", email: "dana@lumen.studio" }, { name: 'O"Neil', email: "o@x.com" }]);
  assert.deepEqual(emails(parseAddressList("Team: a@x.com, B <b@x.com>; c@x.com")), ["a@x.com", "b@x.com", "c@x.com"]);
  assert.deepEqual(parseAddressList("undisclosed-recipients:;"), []);
  assert.deepEqual(parseAddressList("Evil <a@x.com\r\nBcc: b@x.com>"), []);
  assert.deepEqual(parseAddressList(), []);
});

test("a reply goes to the sender alone unless the user chooses everyone", () => {
  assert.deepEqual(replyTarget(message, own, false), { all: false, to: [priya], cc: [] });
  assert.deepEqual(replyTarget(message, own, true), { all: true, to: [priya], cc: [marcus, dana] });
});

test("reply all leaves out the user's own addresses and repeats", () => {
  const recipients = [me, { name: "", email: "arivera+work@gmail.com" }, marcus, { ...marcus, email: "MARCUS@lumen.studio" }, priya];
  assert.deepEqual(replyTarget({ ...message, recipients }, own, true).cc, [marcus]);
});

test("there is no choice when only the user got the message, or it was cached without recipients", () => {
  for (const recipients of [[me], [me, priya], [], undefined]) {
    assert.equal(hasOthers({ ...message, recipients }, own), false);
    assert.deepEqual(replyTarget({ ...message, recipients }, own, true), { all: false, to: [priya], cc: [] });
  }
});

test("Reply-To takes the sender's place, and the user's own message goes to the people it was sent to", () => {
  const list = replyTarget({ ...message, replyTo: "Team <team@lumen.studio>, lead@lumen.studio" }, own, true);
  assert.deepEqual(emails(list.to), ["team@lumen.studio", "lead@lumen.studio"]);
  assert.deepEqual(list.cc, [marcus, dana]);
  assert.deepEqual(replyTarget({ ...message, from: me, recipients: [marcus, dana] }, own, true), { all: true, to: [marcus, dana], cc: [] });
});

test("the reply's headers name exactly the chosen people", () => {
  const head = (all: boolean) => replyMime(message, "ok", own[0], "", replyTarget(message, own, all)).split("\r\n\r\n")[0].replace(/\r\n /g, " ");
  assert.match(head(true), /^To: "Priya" <priya@lumen.studio>$/m);
  assert.match(head(true), /^Cc: "Webb, Marcus" <marcus@lumen.studio>, =\?UTF-8\?B\?[\w+/=]+\?= <dana@lumen.studio>$/m);
  assert.doesNotMatch(head(false), /^Cc:/m);
  const many = Array.from({ length: 200 }, (_, i) => ({ name: "Person " + i, email: `person${i}@example.com` }));
  const long = replyMime(message, "ok", own[0], "", { all: true, to: [priya], cc: many });
  assert.ok(long.split("\r\n").every((line) => line.length < 998));
});
