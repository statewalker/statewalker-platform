// The text of Office documents, as a comparison reads it.

import { strToU8, zipSync } from "fflate";
import { afterEach, expect, test } from "vitest";
import { MAX_TEXT } from "../src/api.js";
import { LIMITS, officeText } from "../src/office.js";
import { textOf } from "../src/sides.js";

const { size } = LIMITS;
afterEach(() => {
  LIMITS.size = size;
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
