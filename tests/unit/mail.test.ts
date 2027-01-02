// Reads sample mail with the structure of real templates: no word may go missing, and the layout stays as recorded.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { Window } from "happy-dom";
import { htmlToBody, textToBody } from "../../src/gmail/body.ts";
import { paragraphText, segmentText } from "../../src/shared/paragraphs.ts";
import { layout } from "./mailLayout.ts";
import type { Part } from "./mailLayout.ts";

globalThis.DOMParser = new Window().DOMParser as unknown as typeof DOMParser;

const FOLDER = new URL("../mail/", import.meta.url);
const samples = readdirSync(FOLDER).filter((name) => /\.(html|txt)$/.test(name));
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "");

/** The letters of a part, without the number a list item gets. */
const shown = (part: Part) => letters(!Array.isArray(part) && part.kind === "item" ? segmentText(part.segments) : paragraphText(part));

/** The letters of a message in order, straight from its source: independent of sizes, styles and everything else the reader weighs. */
function written(source: string): string {
  const { body } = new DOMParser().parseFromString(source, "text/html");
  for (const element of body.querySelectorAll("[data-left-out], style, script")) element.remove();
  return letters(body.textContent ?? "");
}

test("there is sample mail to read", () => assert.ok(samples.length >= 9));

for (const name of samples) {
  test("sample mail: " + name, () => {
    const source = readFileSync(new URL(name, FOLDER), "utf8");
    const { paragraphs, truncated } = name.endsWith(".html") ? htmlToBody(source) : textToBody(source);
    assert.equal(truncated, false);
    if (name.endsWith(".html")) assert.equal(paragraphs.map(shown).join(""), written(source), "every word, once and in order");
    const expected = new URL(`expected/${name.replace(/\.\w+$/, "")}.txt`, FOLDER);
    const read = layout(paragraphs).join("\n") + "\n";
    if (process.env.UPDATE_MAIL) {
      mkdirSync(new URL("expected/", FOLDER), { recursive: true });
      writeFileSync(expected, read);
    }
    assert.equal(read, readFileSync(expected, "utf8"));
  });
}
