// Gmail sends the text of a large part separately, as if it were an attachment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import { paragraphText } from "../../src/shared/paragraphs.ts";

globalThis.DOMParser = new Window().DOMParser as unknown as typeof DOMParser;
globalThis.chrome = {
  runtime: { getURL: (path: string) => path },
  identity: { getRedirectURL: () => "" },
  storage: { session: { get: async (key: string) => ({ [key]: { token: "t", expires: Date.now() + 3_600_000 } }) } },
} as unknown as typeof chrome;
const { loadBody } = await import("../../src/gmail/client.ts");

const base64 = (bytes: string | number[]) => Buffer.from(bytes as string).toString("base64url");

/** Gmail with one message: its parts, and the text it keeps apart by attachment id. */
function gmailWith(payload: unknown, apart: Record<string, string>): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    const id = new URL(url).pathname.match(/\/attachments\/(.+)$/)?.[1];
    if (id) asked.push(id);
    const json = id ? apart[id] && { data: apart[id] } : { threadId: "m", internalDate: "0", snippet: "Just the preview", payload };
    return json ? { ok: true, text: async () => JSON.stringify(json) } : { ok: false, status: 404, text: async () => "{}", headers: new Headers() };
  }) as typeof fetch;
  return asked;
}
const read = async () => (await loadBody("m", "me@example.invalid")).paragraphs.map(paragraphText);

const long = { mimeType: "multipart/mixed", parts: [
  { mimeType: "multipart/alternative", parts: [
    { mimeType: "text/plain", filename: "", body: { attachmentId: "plain" } },
    { mimeType: "text/html", filename: "", body: { attachmentId: "html" } },
  ] },
  { mimeType: "text/plain", filename: "log.txt", body: { attachmentId: "log" } },
] };

test("text that Gmail keeps apart is loaded, and nothing else is", async () => {
  const asked = gmailWith(long, { html: base64("<p>The whole letter</p><p>to its end</p>"), plain: base64("Plain"), log: base64("Log") });
  assert.deepEqual(await read(), ["The whole letter", "to its end"]);
  assert.deepEqual(asked, ["html"], "neither the plain version nor the attached file");
});

test("the plain version is loaded when the HTML has no words", async () => {
  gmailWith(long, { html: base64("<p></p>"), plain: base64("Plain version") });
  assert.deepEqual(await read(), ["Plain version"]);
});

test("text in another charset than UTF-8 reads by the one its part names", async () => {
  const payload = { mimeType: "text/plain", filename: "", headers: [{ name: "Content-Type", value: 'text/plain; charset="gb2312"' }], body: { attachmentId: "text" } };
  gmailWith(payload, { text: base64([0xc4, 0xe3, 0xba, 0xc3]) });
  assert.deepEqual(await read(), ["你好"]);
  gmailWith(payload, { text: base64("你好") });
  assert.deepEqual(await read(), ["你好"], "already converted to UTF-8");
});

test("text that can't be loaded is a failure, so the popup says it shows only a preview", async () => {
  gmailWith(long, {});
  await assert.rejects(loadBody("m", "me@example.invalid"));
});

test("pictures the text places are not listed as attachments; the same kind of file sent along is", async () => {
  const picture = (name: string, id: string) => ({ mimeType: "image/png", filename: name, headers: [{ name: "Content-ID", value: `<${id}>` }], body: { attachmentId: name, size: 9 } });
  gmailWith({ mimeType: "multipart/related", parts: [
    { mimeType: "text/html", body: { data: base64('<p>See the plan</p><img src="cid:plan%40x" alt="Plan"><img src="cid:logo@x" width="12">') } },
    picture("plan.png", "plan@x"), picture("logo.png", "logo@x"), picture("holiday.png", "holiday@x"),
  ] }, {});
  assert.deepEqual((await loadBody("m", "me@example.invalid")).attachments.map((a) => a.name), ["holiday.png"]);
});
