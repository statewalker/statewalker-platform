// The text of Office documents, as a comparison reads it.

import { strToU8, zipSync } from "fflate";
import { afterEach, expect, test } from "vitest";
import { MAX_TEXT } from "../src/api.js";
import { LIMITS, openArchive, TooLarge } from "../src/archive.js";
import { officeText } from "../src/office.js";
import { textOf } from "../src/sides.js";

const limits = { ...LIMITS };
afterEach(() => {
  Object.assign(LIMITS, limits);
});

const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])));
const rels = (...targets: string[]) =>
  `<Relationships>${targets.map((t, i) => `<Relationship Id="r${i + 1}" Target="${t}"/>`).join("")}</Relationships>`;

test("Word: a line per paragraph, without deleted text and a drawing's older copy", () => {
  const doc = zip({
    "word/document.xml":
      '<w:body><w:p><w:r><w:t xml:space="preserve">Tom &amp; </w:t><w:tab/><w:t>Ann&#x21;</w:t></w:r></w:p>' +
      "<w:p/><w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins><w:r><w:t>new</w:t></w:r></w:ins></w:p>" +
      "<w:p><mc:AlternateContent><mc:Choice><w:t>box</w:t></mc:Choice><mc:Fallback><w:t>box</w:t></mc:Fallback></mc:AlternateContent></w:p>" +
      "<w:p><w:r><w:t>a</w:t><w:br/><w:t>b</w:t></w:r></w:p></w:body>",
    "word/comments.xml": "<w:p><w:r><w:t>Why?</w:t></w:r></w:p>",
    "word/header1.xml": "<w:p><w:r><w:t></w:t></w:r></w:p>",
  });
  expect(officeText(doc)?.split("\n")).toEqual([
    "Tom & \tAnn!",
    "new",
    "box",
    "a",
    "b",
    "",
    "[comments]",
    "Why?",
  ]);
});

test("Excel: a line per cell under its sheet's name, the formula beside its value", () => {
  const book = zip({
    "xl/workbook.xml":
      '<workbook><sheets><sheet name="Sales" sheetId="1" r:id="r2"/><sheet name="A &amp; B" sheetId="2" r:id="r1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": rels("worksheets/sheet1.xml", "/xl/worksheets/sheet2.xml"),
    "xl/sharedStrings.xml":
      "<sst><si><t>Name</t></si><si><r><t>two </t></r><r><t>runs</t></r><rPh sb='0'><t>aid</t></rPh></si></sst>",
    "xl/worksheets/sheet1.xml": '<row><c r="A1" t="inlineStr"><is><t>inline</t></is></c></row>',
    "xl/worksheets/sheet2.xml":
      '<row><c r="A1" t="s"><v>0</v></c><c r="B1" s="4"/><c r="C1" t="s"><v>1</v></c></row>' +
      '<row><c r="A2"><f>SUM(B1:B2)</f><v>3.5</v></c></row>',
  });
  expect(officeText(book)?.split("\n")).toEqual([
    "[Sales]",
    "A1: Name",
    "C1: two runs",
    "A2: 3.5  (=SUM(B1:B2))",
    "",
    "[A & B]",
    "A1: inline",
  ]);
});

test("PowerPoint: the slides in the order they are shown, with their notes", () => {
  const slide = (text: string) => `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`;
  const deck = zip({
    "ppt/presentation.xml":
      '<p:sldIdLst><p:sldId id="1" r:id="r2"/><p:sldId id="2" r:id="r1"/></p:sldIdLst>',
    "ppt/_rels/presentation.xml.rels": rels("slides/slide1.xml", "slides/slide2.xml"),
    "ppt/slides/slide1.xml": slide("last"),
    "ppt/slides/slide2.xml": slide("first"),
    "ppt/slides/_rels/slide2.xml.rels": rels("../notesSlides/notesSlide1.xml"),
    "ppt/notesSlides/notesSlide1.xml": slide("say hello"),
  });
  expect(officeText(deck)?.split("\n")).toEqual([
    "[1]",
    "first",
    "[notes]",
    "say hello",
    "",
    "[2]",
    "last",
  ]);
});

test("OpenDocument: its paragraphs and headings", () => {
  const odt = zip({
    "content.xml":
      '<office:text><text:h>Title</text:h><text:p>a<text:s text:c="2"/>b</text:p></office:text>',
  });
  expect(officeText(odt)).toBe("Title\na  b");
});

test("what has no text to compare says why", () => {
  const bytes = new TextEncoder().encode("plain");
  expect(textOf("a.txt", bytes)).toEqual({ kind: "text", text: "plain" });
  expect(textOf("a.txt", undefined)).toEqual({ kind: "absent" });
  expect(textOf("a.png", new Uint8Array([1, 0, 2]))).toEqual({ kind: "binary" });
  // a name that says Word, and bytes that are no archive
  expect(textOf("a.docx", bytes)).toEqual({ kind: "binary" });
  expect(textOf("a.txt", new Uint8Array(MAX_TEXT + 1).fill(65))).toEqual({ kind: "too-large" });
  LIMITS.size = 10;
  const doc = zip({ "word/document.xml": "<w:p><w:t>more than ten</w:t></w:p>" });
  expect(textOf("a.docx", doc)).toEqual({ kind: "too-large" });
});

test("bytes that are not UTF-8 are read apart, and a mark is part of the text", () => {
  const read = (...bytes: number[]) => textOf("a.txt", new Uint8Array(bytes));
  expect(read(0xe9)).toEqual({ kind: "text", text: "é", encoding: "windows-1252" });
  expect(read(0xe8).text).toBe("è");
  expect(read(0xc3, 0xa9)).toEqual({ kind: "text", text: "é" });
  expect(read(0xef, 0xbb, 0xbf, 0x61).text).toBe("\ufeffa");
});

test("a workbook whose elements have a prefix, and an empty shared string keeping its place", () => {
  const book = (value: string) =>
    zip({
      "xl/workbook.xml": `<x:workbook><x:sheets><x:sheet name="S" r:id="r1"/></x:sheets></x:workbook>`,
      "xl/_rels/workbook.xml.rels": rels("worksheets/sheet1.xml"),
      "xl/sharedStrings.xml":
        "<x:sst><x:si><x:t>Bob</x:t></x:si><x:si/><x:si><x:t>Alice</x:t></x:si></x:sst>",
      // C1 says it holds a shared string, and holds none
      "xl/worksheets/sheet1.xml": `<x:row><x:c r="C1" t="s"/><x:c r="A1"><x:v>${value}</x:v></x:c><x:c r="A2" t="s"><x:v>2</x:v></x:c></x:row>`,
    });
  expect(officeText(book("100"))).toBe("[S]\nA1: 100\nA2: Alice");
  expect(officeText(book("999"))).toBe("[S]\nA1: 999\nA2: Alice");
  // no sheet found: no text to compare, rather than none that differs
  expect(officeText(zip({ "xl/workbook.xml": "<workbook/>" }))).toBeUndefined();
});

test("a slide's link that is no address does not hide the deck", () => {
  const deck = zip({
    "ppt/presentation.xml": '<p:sldId id="1" r:id="r1"/>',
    "ppt/_rels/presentation.xml.rels": rels("slides/slide1.xml"),
    "ppt/slides/slide1.xml": "<a:p><a:t>hi</a:t></a:p>",
    "ppt/slides/_rels/slide1.xml.rels":
      '<Relationship Id="r1" Target="http://my site.com:x/a" TargetMode="External"/>',
  });
  expect(officeText(deck)).toBe("[1]\nhi");
});

/** How long reading `files` holds the runtime, and what comes of it. */
function timed(files: Record<string, string>) {
  const bytes = zip(files);
  const from = performance.now();
  let result: string | undefined;
  try {
    result = officeText(bytes);
  } catch (e) {
    result = (e as Error).constructor.name;
  }
  return { result, ms: performance.now() - from };
}

test("tags never closed, or never ended, are read once over", () => {
  const workbook = {
    "xl/workbook.xml": '<sheet name="S" r:id="r1"/>',
    "xl/_rels/workbook.xml.rels": rels("worksheets/sheet1.xml"),
  };
  const sheet = "xl/worksheets/sheet1.xml";
  const many = 300_000;
  const crafted: Record<string, string>[] = [
    { ...workbook, "xl/sharedStrings.xml": "<si>".repeat(many) },
    { ...workbook, "xl/sharedStrings.xml": "<rPh ".repeat(many) },
    { ...workbook, [sheet]: '<c r="">'.repeat(many) },
    { ...workbook, [sheet]: `<c ${"x ".repeat(many)}>${"</c>".repeat(many)}` },
    // one long text, closed again and again
    {
      ...workbook,
      "xl/sharedStrings.xml": `<si><t>${"a\n".repeat(500_000)}</t>${"</si>".repeat(many)}`,
    },
    { ...workbook, [sheet]: `<c t="s"><v>${"0".repeat(1_000_000)}</v>${"</c>".repeat(many)}` },
    { "word/document.xml": "<".repeat(many) },
    { "ppt/presentation.xml": "<p:sldId ".repeat(many) },
  ];
  for (const files of crafted) expect(timed(files).ms).toBeLessThan(3000);
});

test("little that stands for much is too large: a string in many cells, a part shown many times", () => {
  const book = (sheets: string, sheet: string, shared = "") => ({
    "xl/workbook.xml": sheets,
    "xl/_rels/workbook.xml.rels": rels("worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": sheet,
    "xl/sharedStrings.xml": shared,
  });
  const one = '<sheet name="S" r:id="r1"/>';
  const long = `<si><t>${"x".repeat(1_000_000)}</t></si>`;
  expect(timed(book(one, '<c r="A1" t="s"><v>0</v></c>'.repeat(10_000), long)).result).toBe(
    "TooLarge",
  );
  expect(timed(book(one.repeat(1000), "<row/>".repeat(100_000))).result).toBe("TooLarge");
  expect(timed({ "content.xml": '<text:s text:c="1000000000"/>' }).result).toBe("TooLarge");
  // one text of many entities, each found held in memory at once
  expect(timed({ "content.xml": `<a>${"&a;".repeat(1_000_000)}` }).result).toBe("TooLarge");
  // one shared string, in two texts
  const half = `<t>${"\n".repeat(1_500_000)}</t>`;
  expect(timed(book(one, "", `<si>${half}${half}</si>`)).result).toBe("TooLarge");
  // a part that is not there, asked for again and again
  const deck = (target: string) => ({
    "ppt/presentation.xml": '<p:sldId r:id="r1"/>'.repeat(60_000),
    "ppt/_rels/presentation.xml.rels": rels(target),
  });
  expect(timed(deck("x")).result).toBe("TooLarge");
  // and by a name of a megabyte, which is no name
  expect(timed(deck("x".repeat(1_000_000))).ms).toBeLessThan(3000);
});

test("text a reader makes counts as read: spaces cut off again, a long folder in every path", () => {
  const line = '<text:p>abcdefghijklmnop<text:s text:c="1900000"/></text:p>';
  expect(timed({ "content.xml": line.repeat(3000) }).result).toBe("TooLarge");
  // the same line, in a slide shown many times
  const deck = (count: number, slide: string, more: Record<string, string>) => ({
    "ppt/presentation.xml": '<p:sldId r:id="r1"/>'.repeat(count),
    "ppt/_rels/presentation.xml.rels": rels(slide),
    ...more,
  });
  const drawn = '<a:p><a:t>abcdefghijklmnop</a:t><text:s text:c="1900000"/></a:p>';
  expect(timed(deck(3000, "s.xml", { "ppt/s.xml": drawn })).result).toBe("TooLarge");
  const folder = "Ж".repeat(990);
  const links = Array.from({ length: 100_000 }, (_, i) => `<Relationship Id="${i}"/>`).join("");
  const far = deck(1, `/${folder}/s`, { [`${folder}/_rels/s.rels`]: links });
  expect(timed(far).result).toBe("TooLarge");
});

test("what an archive says of its sizes is not believed", () => {
  const doc = zip({ "word/document.xml": `<w:p><w:t>${"a".repeat(5000)}</w:t></w:p>` });
  // the size it unpacks to, in the directory at the end: 0
  const directory = doc.findLastIndex(
    (_, i) => doc[i] === 0x50 && doc[i + 1] === 0x4b && doc[i + 2] === 1,
  );
  new DataView(doc.buffer, doc.byteOffset).setUint32(directory + 24, 0, true);
  expect(officeText(doc)).toHaveLength(5000);
  LIMITS.size = 4000;
  expect(textOf("a.docx", doc)).toEqual({ kind: "too-large" });
});

test("parts that share their packed bytes are too large, before any is read", () => {
  const shared = zipSync({ a: new Uint8Array(1000).map((_, i) => i * 7), b: new Uint8Array(0) });
  const view = new DataView(shared.buffer, shared.byteOffset);
  const first = view.getUint32(shared.length - 6, true);
  const second = first + 46 + view.getUint16(first + 28, true) + view.getUint16(first + 30, true);
  expect(openArchive(shared)?.names).toEqual(["a", "b"]);
  // the second part: the first one's packed bytes
  view.setUint32(second + 20, view.getUint32(first + 20, true), true);
  view.setUint32(second + 42, view.getUint32(first + 42, true), true);
  expect(() => openArchive(shared)).toThrow(TooLarge);
});

test("cells are counted once, and a sheet's own closing tag is no sheet", () => {
  const book = zip({
    "xl/workbook.xml": '<sheets><sheet name="S" r:id="r1"></sheet></sheets>',
    "xl/_rels/workbook.xml.rels": rels("worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": `<c r="A1"><v>${"1".repeat(1_500_000)}</v></c>`,
  });
  expect(officeText(book)).toHaveLength(1_500_000 + "[S]\nA1: ".length);
});

test("a document that takes too long to read is too large", () => {
  LIMITS.time = -1;
  expect(textOf("a.docx", zip({ "word/document.xml": "<w:p/>" }))).toEqual({ kind: "too-large" });
});
