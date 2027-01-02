import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import { callToAction, htmlToBody, linkify, safeHref, textToBody } from "../../src/gmail/body.ts";
import type { Segment } from "../../src/shared/types.ts";

// The popup parses mail HTML with the browser's DOMParser; happy-dom provides one for Node.
globalThis.DOMParser = new Window().DOMParser as unknown as typeof DOMParser;

const show = (paragraphs: Segment[][]) => paragraphs.map((p) => p.map((s) => (s.href ? `[${s.text}](${s.href})` : s.text)).join(""));

const VERIFY_EMAIL = `<html><head><style>.x{color:red}</style></head><body>
<div style="display:none;max-height:0">Preheader you should not see</div>
<table><tr><td><h1>Verify Your Email</h1></td></tr>
<tr><td><p>Hi Zhiqi,</p><p>Please verify your email address.</p></td></tr>
<tr><td align="center"><a href="https://account.example.com/verify?t=abc">Verify your email</a></td></tr>
<tr><td>Or enter the verification code: <strong>915492</strong></td></tr>
<tr><td>For your security, do not share this code.</td></tr>
<tr><td>Visit <a href="https://help.example.com">our help center</a> or <a href="javascript:alert(1)">this</a>.<br>Thanks</td></tr>
</table><div class="gmail_quote">On Mon someone wrote: old</div><script>alert(1)</script></body></html>`;

test("table-layout HTML becomes separate paragraphs with safe links only", () => {
  assert.deepEqual(show(htmlToBody(VERIFY_EMAIL).paragraphs), [
    "Verify Your Email",
    "Hi Zhiqi,",
    "Please verify your email address.",
    "[Verify your email](https://account.example.com/verify?t=abc)",
    "Or enter the verification code: 915492",
    "For your security, do not share this code.",
    "Visit [our help center](https://help.example.com/) or this.\nThanks",
  ]);
});

test("a lone short link is a call to action that names its domain", () => {
  const paragraphs = htmlToBody(VERIFY_EMAIL).paragraphs;
  assert.deepEqual(paragraphs.map(callToAction).filter(Boolean), [
    { text: "Verify your email", href: "https://account.example.com/verify?t=abc", host: "account.example.com" },
  ]);
  assert.equal(callToAction([{ text: "https://example.com", href: "https://example.com/" }]), null, "bare URLs stay links");
});

test("only http, https and mailto links survive", () => {
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("data:text/html,hi"), null);
  assert.equal(safeHref(" mailto:a@b.com "), "mailto:a@b.com");
  assert.equal(safeHref("not a url"), null);
});

test("plain text links URLs, trims trailing punctuation and drops quoted replies", () => {
  assert.deepEqual(linkify("See https://example.com/a?b=1, then reply."), [
    { text: "See " }, { text: "https://example.com/a?b=1", href: "https://example.com/a?b=1" }, { text: ", then reply." },
  ]);
  assert.deepEqual(show(textToBody("Hello\n\nSee https://x.io.\n\nOn Mon, Jan 1, 2026 Bob wrote:\n> old").paragraphs), ["Hello", "See [https://x.io](https://x.io/)."]);
});

test("a forwarded message is shown whole, a quoted one is not", () => {
  const quote = (attribution: string, text: string) =>
    `<div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">${attribution}<br></div>${text}</div>`;
  const reply = quote("On Mon, Jan 4, 2027 Bob wrote:", "<p>old</p>");
  for (const line of ["---------- Forwarded message ---------", "---------- 转发的邮件 ---------"]) {
    const shown = show(htmlToBody(`<div>Please confirm by Friday</div>${quote(line, `<p>Room 204 at 3pm</p>${reply}`)}`).paragraphs);
    assert.deepEqual(shown, ["Please confirm by Friday", line, "Room 204 at 3pm", "On Mon, Jan 4, 2027 Bob wrote:", "old"]);
  }
  assert.deepEqual(show(htmlToBody(`<div>Yes</div>${quote("On Mon, Jan 4, 2027 Bob wrote:", `<p>See below</p>${quote("---------- Forwarded message ---------", "old")}`)}`).paragraphs), ["Yes"]);
  const cite = (text: string) => `<div>FYI</div><blockquote type="cite"><div>${text}</div><div>Room 204</div></blockquote>`;
  assert.deepEqual(show(htmlToBody(cite("Begin forwarded message:")).paragraphs), ["FYI", "Begin forwarded message:", "Room 204"]);
  assert.deepEqual(show(htmlToBody(cite("-----Original Message-----")).paragraphs), ["FYI"]);
  const plain = "FYI\n\n---------- Forwarded message ---------\nFrom: Bob\n\nRoom 204\n\nOn Mon, Jan 4, 2027 Ann wrote:\n> Where?";
  assert.deepEqual(show(textToBody(plain).paragraphs).slice(-2), ["Room 204", "On Mon, Jan 4, 2027 Ann wrote:\n> Where?"]);
});

test("long bodies are cut at the limit and say so", () => {
  const html = Array.from({ length: 50 }, (_, i) => `<p>${"word ".repeat(40)}${i}</p>`).join("");
  const { paragraphs, truncated } = htmlToBody(html, 1000);
  const total = paragraphs.reduce((sum, p) => sum + p.reduce((s, seg) => s + seg.text.length, 0), 0);
  assert.ok(total <= 1300, `kept ${total} characters`);
  assert.equal(truncated, true);
  assert.equal(htmlToBody(html).truncated, false);
  assert.equal(htmlToBody("<p>1234567890</p><p> </p>", 10).truncated, false, "nothing but space is left out");
  assert.equal(textToBody("x".repeat(11), 10).truncated, true);
  assert.equal(textToBody("x".repeat(10) + "\n", 10).truncated, false);
});
