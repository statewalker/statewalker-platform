// E-books read as documents: chapters in reading order, by their headings or the table of
// contents; and books that can't be read.

import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { epubDocument } from "../src/epub.js";
import { epub } from "./epub.js";

const zip = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])));
const reasonOf = (bytes: Uint8Array) => {
  try {
    epubDocument("a.epub", bytes).markdown();
  } catch (e) {
    return (e as { reason?: string }).reason ?? e;
  }
  return undefined;
};
const outline = (bytes: Uint8Array) =>
  epubDocument("a.epub", bytes).sections.map(({ key, title, level }) => [key, title, level]);

const CHAPTERS = {
  "cover.xhtml": "<img src='c.png'/>",
  "front.xhtml": "<p>For A.</p>",
  "one.xhtml":
    "<p>Chapter 1</p><h1>Loomings</h1><p>Call me <i>Ishmael</i>.</p><h2>Later</h2><p>b</p>",
  "one-b.xhtml": "<p>The end of the first.</p>",
  "two%20a.xhtml": "<p>No heading&nbsp;here.</p><p id='s'>The Ship</p><p>c</p>",
};
const NAV = `<nav epub:type="landmarks"><ol><li><a href="front.xhtml">no</a></li></ol></nav>
  <nav epub:type="toc"><ol><li><a href="one.xhtml">I</a></li>
  <li><a href="two%20a.xhtml"><span>The</span> Second</a><ol><li><a href="two%20a.xhtml#s">The Ship</a></li></ol></li></ol></nav>`;

test("chapters by their headings, else by the table of contents, in reading order", () => {
  const book = epub(CHAPTERS, { nav: NAV });
  expect(outline(book)).toEqual([
    ["", "A Book", 0],
    ["loomings", "Loomings", 1],
    ["later", "Later", 2],
    ["the-second", "The Second", 1],
    ["the-ship", "The Ship", 2],
  ]);
  const document = epubDocument("a.epub", book);
  expect(document.markdown("")).toBe("For A.");
  expect(document.markdown("loomings")).toBe("Chapter 1\n\n# Loomings\n\nCall me _Ishmael_.");
  expect(document.markdown("later")).toBe("## Later\n\nb\n\nThe end of the first.");
  expect(document.markdown("the-second")).toBe("# The Second\n\nNo heading here.");
  expect(document.blocks()).toEqual(epubDocument("a.epub", book).blocks());
  expect(new Set(document.blocks().map((b) => b._key)).size).toBe(document.blocks().length);
});

test("an older book: its contents are an NCX", () => {
  const ncx = `<ncx><navMap><navPoint><navLabel><text>First</text></navLabel><content src='front.xhtml'/>
    <navPoint><navLabel><text>Inner</text></navLabel><content src='one-b.xhtml'/></navPoint></navPoint></navMap></ncx>`;
  expect(outline(epub({ "front.xhtml": "<p>a</p>", "one-b.xhtml": "<p>b</p>" }, { ncx }))).toEqual([
    ["first", "First", 1],
    ["inner", "Inner", 2],
  ]);
});

test("books that can't be read", () => {
  expect(reasonOf(strToU8("text"))).toBe("damaged");
  expect(reasonOf(zip({ "a.txt": "x" }))).toBe("damaged");
  expect(reasonOf(epub({ "a.xhtml": "<img src='a.png'/>" }))).toBe("no-text");
  const encrypted = (uri: string) =>
    `<encryption><enc:EncryptedData><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData></encryption>`;
  const book = (uri: string) =>
    epub({ "a.xhtml": "<p>a</p>" }, { more: { "META-INF/encryption.xml": encrypted(uri) } });
  expect(reasonOf(book("OEBPS/a.xhtml"))).toBe("protected");
  // hidden fonts hide no text
  expect(reasonOf(book("OEBPS/font.otf"))).toBeUndefined();
});

test("a small file made to be a large book is refused in time", () => {
  // made before the clock starts: packing them takes longer than refusing them
  const large = epub({ "a.xhtml": `<p>${"a ".repeat(20_000_000)}</p>` });
  // the same chapter, again and again
  const refs = Array.from({ length: 50_000 }, () => '<itemref idref="c0"/>').join("");
  const repeated = epub({ "a.xhtml": "<p>a</p>" }, { spine: refs });
  const from = performance.now();
  expect(reasonOf(large)).toBe("too-large");
  expect(reasonOf(repeated)).toBeUndefined();
  expect(performance.now() - from).toBeLessThan(5000);
});
