import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import { htmlToBody, textToBody } from "../../src/gmail/body.ts";
import { callToAction, linkify, safeHref, shownText } from "../../src/gmail/links.ts";
import { paragraphText } from "../../src/shared/paragraphs.ts";
import type { Block, Segment } from "../../src/shared/types.ts";

// The popup parses mail HTML with the browser's DOMParser; happy-dom provides one for Node.
globalThis.DOMParser = new Window().DOMParser as unknown as typeof DOMParser;

type Part = Segment[] | Block;
const withLinks = (segments: Segment[]) => segments.map((s) => (s.href ? `[${s.text}](${s.href})` : s.text)).join("");
const show = (parts: Part[]) => parts.map((part) => (Array.isArray(part) ? withLinks(part) : "segments" in part ? withLinks(part.segments) : paragraphText(part)));
/** Each part with its kind, for tests about layout. */
const layout = (parts: Part[]) => parts.map((part) => {
  if (Array.isArray(part)) return "p " + withLinks(part);
  const { kind, quote } = part;
  const detail = kind === "item" ? part.depth + (part.marker ?? "") : kind === "heading" ? part.level : kind === "text" && part.small ? "small" : "";
  return `${quote ? ">".repeat(quote) + " " : ""}${kind}${detail} ${show([part])[0]}`.trim();
});
const html = (source: string) => layout(htmlToBody(source).paragraphs);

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
  assert.deepEqual(paragraphs.flatMap((p) => (Array.isArray(p) ? callToAction(p) ?? [] : [])), [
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
  const long = Array.from({ length: 50 }, (_, i) => `<p>${"word ".repeat(40)}${i}</p>`).join("");
  const { paragraphs, truncated } = htmlToBody(long, 1000);
  const total = paragraphs.reduce((sum, p) => sum + paragraphText(p).length, 0);
  assert.ok(total <= 1300, `kept ${total} characters`);
  assert.equal(truncated, true);
  assert.equal(htmlToBody(long).truncated, false);
  assert.equal(htmlToBody("<p>1234567890</p><p> </p>", 10).truncated, false, "nothing but space is left out");
  assert.equal(textToBody("x".repeat(11), 10).truncated, true);
  assert.equal(textToBody("x".repeat(10) + "\n", 10).truncated, false);
});

test("text inside a layout that sets its size to zero is read, text that stays at zero is not", () => {
  assert.deepEqual(html(`<table><tr><td style="font-size:0px;padding:4px"><div style="font-size:14px">Arriving Tuesday</div></td></tr>
    <tr><td style="font-size:0px"><a style="font-size:14px" href="https://a.example/1">Privacy</a> <span style="font-size:14px">and terms</span></td></tr>
    <tr><td style="font-size:0">spacer</td></tr><tr><td><span style="font-size:1px">preheader</span></td></tr></table>`),
  ["p Arriving Tuesday", "p [Privacy](https://a.example/1) and terms"]);
});

test("headings, lists, quotes, rules, code and emphasis keep their form", () => {
  assert.deepEqual(html(`<h1>Grades</h1><p>Published:</p><ul><li>Quiz<ul><li>In class</li></ul></li></ul><ol start="3"><li><p>Check</p><p>Twice</p></li><li>Reply</li></ol>
    <hr><blockquote>Settle this<blockquote>first</blockquote></blockquote><pre>git pull\n  npm test</pre><p>Joe writes a little more here, so that this is ordinary text.</p>`), [
    "heading1 Grades", "p Published:", "item1• Quiz", "item2• In class", "item13. Check", "item1 Twice", "item14. Reply", "rule",
    "> text Settle this", ">> text first", "pre git pull\n  npm test", "p Joe writes a little more here, so that this is ordinary text.",
  ]);
  assert.deepEqual(htmlToBody(`<p>Now <s>$18</s> <b>$14</b>, <i>today</i> only, with <code>SAVE</code> at the checkout</p>`).paragraphs, [[
    { text: "Now " }, { text: "$18", strike: true }, { text: " " }, { text: "$14", bold: true }, { text: ", " }, { text: "today", italic: true },
    { text: " only, with " }, { text: "SAVE", code: true }, { text: " at the checkout" },
  ]]);
  assert.deepEqual(htmlToBody("<b>All of it is bold</b>").paragraphs, [[{ text: "All of it is bold" }]], "bold everywhere stresses nothing");
});

test("text size tells headings and fine print from the message", () => {
  const body = `<div style="font-size:14px">${"Your plan renews on Friday. ".repeat(4)}</div>`;
  assert.deepEqual(html(`<div style="font-size:24px">Your plan</div>${body}<div style="font-size:11px">1 Main St</div>`),
    ["heading1 Your plan", "p " + "Your plan renews on Friday. ".repeat(4).trim(), "textsmall 1 Main St"]);
  assert.deepEqual(html(`<div style="font-size:24px">${"Large print for everyone. ".repeat(4)}</div>`), ["p " + "Large print for everyone. ".repeat(4).trim()]);
});

test("tables keep their rows, layout tables don't become tables", () => {
  const [prices] = htmlToBody(`<table border="1"><tr><th>Item</th><th>Qty</th><th>Price</th></tr><tr><td>Kit</td><td>1</td><td>$24</td></tr>
    <tr><td colspan="2">Total</td><td>$24</td></tr></table>`).paragraphs;
  assert.deepEqual(prices, { kind: "table", head: true, rows: [[[{ text: "Item" }], [{ text: "Qty" }], [{ text: "Price" }]],
    [[{ text: "Kit" }], [{ text: "1" }], [{ text: "$24" }]], [[{ text: "Total" }], [], [{ text: "$24" }]]] });
  const pair = (label: string, value: string) => `<tr><td><table><tr><td>${label}</td><td width="8">&nbsp;</td><td>${value}</td></tr></table></td></tr>`;
  assert.deepEqual(html(`<table>${pair("Ship to", "Portland")}${pair("Total", "$24")}</table>`), ["table Ship to\tPortland\nTotal\t$24"]);
  const column = (text: string) => `<td><p>${text.repeat(12)}</p></td>`;
  assert.deepEqual(html(`<table><tr>${column("Left side ")}${column("Right side ")}</tr></table>`).map((line) => line.slice(0, 7)), ["p Left ", "p Right"]);
  assert.deepEqual(html(`<table><tr><td>•</td><td>First</td></tr><tr><td>2.</td><td>Second</td></tr></table>`), ["item1• First", "item12. Second"]);
  assert.deepEqual(html(`<p>Your code</p><table><tr>${[..."482913"].map((digit) => `<td>${digit}</td>`).join("")}</tr></table>`), ["p Your code", "p 482913"]);
});

test("lines of a hand-written message stay together until an empty line", () => {
  assert.deepEqual(html(`<div dir="ltr"><div>Hi Alex,</div><div><br></div><div>Two questions:</div><div>• Marcus?</div><div>• Projector?</div><div><br></div><div>Best,</div><div>Priya</div>
    <div><br></div><div class="gmail_signature">Design lead<br>Lumen</div></div>`),
  ["p Hi Alex,", "p Two questions:", "item1• Marcus?", "item1• Projector?", "p Best,\nPriya", "textsmall Design lead\nLumen"]);
  assert.deepEqual(html(`<p class="MsoNormal" style="margin:0in">One</p><p class="MsoNormal" style="margin:0in">Two</p><p class="MsoNormal">&nbsp;</p><p class="MsoNormal">Three</p>
    <p class="MsoListParagraph" style="mso-list:l0 level2 lfo1"><span style="mso-list:Ignore">a)<span>&nbsp; </span></span>Four</p>`), ["p One\nTwo", "p Three", "item2a. Four"]);
});

test("a card is one link, and only a real button is shown as one", () => {
  const line = (size: number, text: string) => `<span style="display:block;font-size:${size}px">${text}</span>`;
  assert.deepEqual(html(`<a href="https://a.example/1">${line(15, "Northwind")}${line(19, "Engineering intern")}${line(15, "New York")}</a>`),
    ["p Northwind\n[Engineering intern](https://a.example/1)\nNew York"]);
  const button = `<p><a style="background:#000;color:#fff" href="https://a.example/renew">Renew</a></p>`;
  assert.deepEqual(html(`<p><a href="https://a.example/v">View in browser</a></p><p>Your plan ends soon.</p>${button}`),
    ["text [View in browser](https://a.example/v)", "p Your plan ends soon.", "p [Renew](https://a.example/renew)"]);
});

test("pictures are never loaded; the words they stand for are kept", () => {
  const picture = (alt: string, width = 600) => `<p><a href="https://a.example/1"><img src="https://a.example/i.png" alt="${alt}" width="${width}"></a></p>`;
  assert.deepEqual(html(`${picture("Acme")}<p>Hello <img alt="🙂" src="x"></p>${picture("Shop the sale")}${picture("Instagram", 24)}`), ["p Hello 🙂", "p [Shop the sale](https://a.example/1)"]);
  assert.deepEqual(html(`<img src="https://a.example/i.png" alt="Winter sale, 20% off">`), ["p Winter sale, 20% off"]);
});

test("characters that hide or reorder text are dropped, ones that join letters stay", () => {
  assert.deepEqual(html("<p>\u034f \u200c \u00ad \u034f \u200c</p><p>Order \u202b112-85</p><p>👩\u200d💻 می\u200cخواهم</p>"), ["p Order 112-85", "p 👩\u200d💻 می\u200cخواهم"]);
});

test("plain text loses its hard wraps and keeps lists, columns, separators and the signature", () => {
  const text = `Thanks for getting in touch about the community garden. We have gone
through the applications and would like to offer you plot 14, which is
next to the tool shed.

To do:
- Sign the agreement
- Pay the fee

Plot          $40
Key deposit   $10

--------------------

Best,
Dana

-- \nElm Street Garden`;
  assert.deepEqual(layout(textToBody(text).paragraphs), [
    "p Thanks for getting in touch about the community garden. We have gone through the applications and would like to offer you plot 14, which is next to the tool shed.",
    "p To do:", "item1• Sign the agreement", "item1• Pay the fee", "pre Plot          $40\nKey deposit   $10", "rule", "p Best,\nDana", "textsmall Elm Street Garden",
  ]);
  assert.deepEqual(layout(textToBody("Hi,\n\n- Marcus").paragraphs), ["p Hi,", "p - Marcus"], "one dash is not a list");
});

test("a long address is shown by its site, a short one and link text as they are", () => {
  const href = "https://click.example.com/v2/track?token=" + "x".repeat(80);
  assert.equal(shownText({ text: href, href }), "click.example.com/v2/track…");
  assert.equal(shownText({ text: "https://example.com/a", href: "https://example.com/a" }), "https://example.com/a");
  assert.equal(shownText({ text: "Track " + "your parcel ".repeat(6), href }), "Track " + "your parcel ".repeat(6));
});

test("a link rewritten by a mail filter is shown by where it goes", () => {
  const pad = "&d=" + "x".repeat(60);
  const shown = (href: string) => shownText({ text: href, href });
  assert.equal(shown(`https://urldefense.proofpoint.com/v2/url?u=https-3A__code.example_settings_security-2Dlog${pad}`), "code.example/settings/secur…");
  assert.equal(shown(`https://urldefense.com/v3/__https:/code.example/contact__;!!${"x".repeat(40)}`), "code.example/contact");
  assert.equal(shown(`https://nam01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fcode.example%2Fa${pad}`), "code.example/a");
  assert.equal(shown(`https://www.google.com/url?q=https://code.example/a${pad}`), "code.example/a");
  assert.match(shown(`https://urldefense.proofpoint.com/v2/url?u=javascript-3Aalert${pad}`), /^urldefense/);
  assert.match(shown(`https://urldefense.proofpoint.com/v2/url?u=-zz${pad}`), /^urldefense/);
  const href = `https://urldefense.proofpoint.com/v2/url?u=https-3A__www.code.example_a${pad}`;
  assert.deepEqual(callToAction([{ text: "Open", href }]), { text: "Open", href, host: "code.example" }, "the link itself stays as sent");
});

test("a form receipt shows which answers were chosen", () => {
  const choice = (role: string, checked: boolean, label: string) =>
    `<table><tr><td><div role="${role}" aria-checked="${checked}" aria-label="${label}"></div></td><td></td><td>${label}</td></tr></table>`;
  assert.deepEqual(html(choice("radio", true, "Morning") + choice("radio", false, "Evening") + choice("checkbox", true, "I agree") + choice("checkbox", false, "Send news")),
    ["item1◉ Morning", "item1○ Evening", "item1☑ I agree", "item1☐ Send news"]);
});

test("large sentences, drawn lines and long address lists don't take over", () => {
  const sentence = "<b>Plan ahead:</b> set up an alert for the route you take most days, and leave when the road is clear.";
  assert.deepEqual(html(`<p style="font-size:20px">Your week</p><p style="font-size:16px">${sentence}</p><p style="font-size:12px">${"Terms apply to every trip. ".repeat(10)}</p>`).slice(0, 2),
    ["heading1 Your week", "p Plan ahead: set up an alert for the route you take most days, and leave when the road is clear."]);
  assert.deepEqual(html("<p>One</p><p>──────────</p><p>Two</p><p>---</p><p>Three</p>"), ["p One", "rule", "p Two", "rule", "p Three"]);
  const guests = (count: number) => Array.from({ length: count }, (_, i) => `<div><a href="mailto:g${i}@example.com">Guest ${i}</a></div>`).join("");
  assert.equal(html(`<p>Guests</p>${guests(8)}`).length, 2);
  assert.equal(html(`<p>Guests</p>${guests(3)}`).length, 4);
  assert.deepEqual(html('<p>Best,</p><span class="gmail_signature_prefix">-- </span><br><div class="gmail_signature">Dana</div>'), ["p Best,", "textsmall Dana"]);
});

test("space, marks and picture descriptions that only make sense in the sender's layout", () => {
  const gap = '<span style="display:inline-block;width:8px"></span>';
  assert.deepEqual(html(`<p>Hello</p><p><span>Ann Lee</span>${gap}<span>Operations</span></p>
<p><span style="display:inline-block;margin:0 10px 4px 0">555 0100</span><span style="display:inline-block">555 0101</span></p>`), ["p Hello", "p Ann Lee Operations", "p 555 0100 555 0101"]);
  const digits = [..."4821"].map((digit) => `<span style="display:inline-block;margin:0 4px">${digit}</span>`).join("");
  assert.deepEqual(html(`<p>Your code</p><p>${digits}</p>`), ["p Your code", "p 4821"]);
  assert.deepEqual(html("<p>We do this:</p><p>✓</p><p>Carry the boxes</p><p>★</p><p>Keep them dry</p>"), ["p We do this:", "item1✓ Carry the boxes", "item1★ Keep them dry"]);
  const story = (alt: string, title: string) => `<p><a href="https://news.example/1"><img alt="${alt}" src="a.png"></a></p><p>${title}</p>`;
  const linked = '<a href="https://news.example/2">Students win</a>';
  assert.deepEqual(html(`<p>News</p>${story("Photo of two students", linked)}${story("decorative image", linked)}`), ["p News", "text [Students win](https://news.example/2)", "text [Students win](https://news.example/2)"]);
  assert.match(html(`<p>News</p>${story("Photo of two students", "Students win")}`)[1], /Photo of two students/, "the only link stays");
  assert.deepEqual(html('<p>Presale starts Thursday at ten in the morning.</p><pre style="font-family:sans-serif">CODE: <b>PINE</b></pre>'), ["p Presale starts Thursday at ten in the morning.", "p CODE: PINE"]);
});

test("the footer of a mailing is fine print, whatever its size", () => {
  const terms = `*Offer terms: ${"one use for each customer. ".repeat(10)}`;
  const body = "<h1>Big sale</h1><p>Everything is cheaper this week.</p><p>Come and see us.</p>";
  const footer = `<p>${terms}</p><p>© 2027 Example Shop</p><p>1 Main St</p><p><a href="https://shop.example/u">Unsubscribe</a></p>`;
  assert.deepEqual(html(body + footer).map((line) => line.split(" ")[0]), ["heading1", "p", "p", "textsmall", "textsmall", "textsmall", "textsmall"]);
  assert.deepEqual(html("<p>Hi Sam,</p><p>Please unsubscribe me from the list.</p><p>Thanks,</p><p>Ann</p>").map((line) => line.split(" ")[0]), ["p", "p", "p", "p"]);
  assert.equal(html(`<p>You are receiving this email because you joined.</p>${"<p>News of the day.</p>".repeat(4)}`).filter((line) => line.startsWith("textsmall")).length, 0);
});

test("pictures are drawn where the message has them, and those on the sender's site only when allowed", () => {
  const attached = new Map([["plan@x", { id: "a1", type: "image/png" }]]);
  const source = `<p>Hello</p><p><img src="cid:plan%40x" alt="Plan" width="300"></p>
<table><tr><td><a href="https://shop.example/1"><img src="http://pics.example/1.png" alt="Lamp" width="80"></a></td><td>Desk lamp</td><td>$20.00</td></tr></table>
<table><tr><td><img src="https://pics.example/2.png" width="200"></td><td><img src="https://pics.example/3.png" alt="Rug"></td></tr></table>
<img src="https://pics.example/open.png"><img src="https://pics.example/dot.png" width="1" height="1" alt="dot"><img src="https://pics.example/icon.png" width="24" alt="Chat">
<img src="data:image/svg+xml;base64,PHN2Zy8+" alt="Drawing" width="200"><img src="javascript:alert(1)" alt="Script" width="200"><img src="cid:missing" alt="Gone" width="200">`;
  const pictures = (remote: boolean) => htmlToBody(source, 20_000, { attached, remote }).paragraphs
    .flatMap((part) => (!Array.isArray(part) && part.kind === "pictures" ? [part.items.map(({ src, attachment }) => src ?? attachment?.id)] : []));
  assert.deepEqual(pictures(false), [["a1"]]);
  assert.deepEqual(pictures(true), [["a1"], ["https://pics.example/1.png"], ["https://pics.example/2.png", "https://pics.example/3.png"]]);
  assert.equal(htmlToBody(source, 20_000, { attached }).picturesLeftOut, true);
  assert.ok(htmlToBody(source, 20_000, { remote: true }).paragraphs.some((part) => !Array.isArray(part) && part.kind === "table"), "the text beside a picture keeps its columns");
  assert.equal(htmlToBody('<p>Hi</p><img src="https://pics.example/open.png">').picturesLeftOut, undefined, "a tracking dot is nothing to show");
});
