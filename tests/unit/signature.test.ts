import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import { withSignature } from "../../src/shared/signature.ts";
import type { Message } from "../../src/shared/types.ts";

globalThis.DOMParser = new Window().DOMParser as unknown as typeof DOMParser;

const session = new Map<string, unknown>();
globalThis.chrome = {
  runtime: { getURL: (path: string) => path },
  identity: { getRedirectURL: () => "" },
  storage: {
    session: {
      get: async (key: string) => (session.has(key) ? { [key]: session.get(key) } : {}),
      set: async (items: Record<string, unknown>) => Object.entries(items).forEach(([k, v]) => session.set(k, v)),
      remove: async (key: string) => void session.delete(key),
    },
  },
} as unknown as typeof chrome;
const { replyMime } = await import("../../src/gmail/client.ts");
const { loadSignature, pickSendAs, removeSignature, signatureText } = await import("../../src/gmail/signature.ts");

const decode = (mime: string): string => {
  const body = mime.split("\r\n\r\n").slice(1).join("\r\n\r\n");
  return new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\r\n/g, "")), (c) => c.charCodeAt(0)));
};

const original: Message = {
  id: "1", threadId: "t1", accountId: "work", receivedAt: 0, snippet: "",
  from: { name: "Priya Natarajan", email: "priya@lumen.studio" }, subject: "Design review",
  rfcId: "<abc@mail>",
};

test("a reply without a signature is exactly the typed text", () => {
  assert.equal(decode(replyMime(original, "Sounds good\n", "alex@lumen.studio")), "Sounds good\r\n");
  assert.equal(decode(replyMime(original, "Sounds good", "alex@lumen.studio", "  \n ")), "Sounds good");
});

test("a reply ends with the signature after a blank line and the -- separator", () => {
  const mime = replyMime(original, "Sounds good\n\n", "alex@lumen.studio", "Alex Rivera\nLumen Studio — Design");
  assert.equal(decode(mime), "Sounds good\r\n\r\n-- \r\nAlex Rivera\r\nLumen Studio — Design");
  assert.match(mime, /^Content-Type: text\/plain; charset=UTF-8$/m);
  assert.match(mime, /^In-Reply-To: <abc@mail>$/m);
});

test("a signature that brings its own separator is not given a second one", () => {
  assert.equal(withSignature("Thanks", "--\nAlex"), "Thanks\n\n--\nAlex");
  assert.equal(withSignature("Thanks", "-- \nAlex"), "Thanks\n\n-- \nAlex");
  assert.equal(withSignature("Thanks", "--Alex"), "Thanks\n\n-- \n--Alex");
});

test("Gmail's HTML signature becomes plain lines, links keep their address, images go", () => {
  const html = `<div dir="ltr"><div><b>Alex Rivera</b></div><div>Design Lead&nbsp;&amp; Founder</div>`
    + `<div><a href="https://lumen.studio">Lumen Studio</a> | <a href="https://lumen.studio/">lumen.studio</a></div>`
    + `<div><a href="mailto:alex@lumen.studio">alex@lumen.studio</a></div>`
    + `<div><a href="https://lumen.studio"><img src="https://lumen.studio/logo.png" alt="Lumen"></a></div>`
    + `<div><br></div><div><br></div><div>Tel 555 0100<br>Berlin</div>`
    + `<style>.x{color:red}</style><a href="javascript:alert(1)">Click</a></div>`;
  assert.equal(signatureText(html),
    "Alex Rivera\nDesign Lead & Founder\nLumen Studio <https://lumen.studio> | lumen.studio\nalex@lumen.studio\n\nTel 555 0100\nBerlin\nClick");
  assert.equal(signatureText(""), "");
  assert.equal(signatureText("<div><img src=x></div>"), "");
});

test("the signature comes from the reply's address, else the primary one", () => {
  const list = [
    { sendAsEmail: "alex@lumen.studio", isPrimary: true, signature: "main" },
    { sendAsEmail: "Hello@Ovenlight.shop", signature: "shop" },
  ];
  assert.equal(pickSendAs(list, "hello@ovenlight.shop")?.signature, "shop");
  assert.equal(pickSendAs(list, "")?.signature, "main");
  assert.equal(pickSendAs(list, "other@example.com")?.signature, "main");
  assert.equal(pickSendAs([], "alex@lumen.studio"), undefined);
});

test("signatures are cached in session storage and read again from Gmail when stale", async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ sendAs: [{ sendAsEmail: "alex@lumen.studio", isPrimary: true, signature: "<div>Alex</div>" }] }));
  }) as typeof fetch;
  const now = Date.now();
  session.set("grant:me@gmail.com", { token: "t", expires: now + 3_600_000 });
  assert.equal(await loadSignature("me@gmail.com", "Alex@lumen.studio", now), "Alex");
  assert.equal(await loadSignature("me@gmail.com", "alex@lumen.studio", now + 60_000), "Alex");
  assert.equal(calls, 1);
  assert.deepEqual([...session.keys()], ["grant:me@gmail.com", "lg:signature:me@gmail.com"]);
  await loadSignature("me@gmail.com", "alex@lumen.studio", now + 11 * 60_000);
  assert.equal(calls, 2);
  await removeSignature("me@gmail.com");
  assert.deepEqual([...session.keys()], ["grant:me@gmail.com"]);
});
