// What keeps a Word document read-only in DOCX Editor: tracked changes and comments, which it does
// not show.

import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { reviewed } from "../client/reviewed.js";

const by = 'w:id="1" w:author="Anne" w:date="2026-01-01T00:00:00Z"';
const file = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [`word/${k}`, strToU8(v)])));

test.each([
  ["inserted text", { "document.xml": `<w:p><w:ins ${by}><w:r/></w:ins></w:p>` }, true],
  ["deleted text in a header", { "header2.xml": `<w:del ${by}/>` }, true],
  ["a changed look", { "document.xml": `<w:rPr><w:rPrChange ${by}/></w:rPr>` }, true],
  ["a moved paragraph of a note", { "footnotes.xml": `<w:moveFrom ${by}/>` }, true],
  ["a comment", { "comments.xml": `<w:comments><w:comment ${by}/></w:comments>` }, true],
  ["the main part of Word for the web", { "document2.xml": `<w:ins ${by}/>` }, true],
  ["comments in another part", { "comments2.xml": `<w:comment ${by}/>` }, true],
  ["an empty list of comments", { "comments.xml": "<w:comments/>" }, false],
  ["an inner border and plain text", { "document.xml": "<w:insideH/><w:t>w:ins</w:t>" }, false],
  ["the changes' settings alone", { "settings.xml": "<w:trackRevisions/>" }, false],
])("%s", (_what, parts, expected) => {
  expect(reviewed(file(parts as Record<string, string>))).toBe(expected);
});

test("what is no Word file is left to the engine", () => {
  expect(reviewed(strToU8("plain"))).toBe(false);
});
