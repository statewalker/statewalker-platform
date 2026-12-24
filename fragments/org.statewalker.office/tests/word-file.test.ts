// @vitest-environment jsdom
// Saving a Word document edited on Extend's engine: the file keeps what the engine leaves out of a
// paragraph it changed. The engine's files are written here by hand, as it writes them: without
// notes, comments, bookmarks, fields, content controls and tracked changes.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { expect, test } from "vitest";
import { mergeWord } from "../client/word-file.js";

const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`;
const xml = (body: string) => `<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`;
const word = (body: string, parts: Record<string, string> = {}) =>
  zipSync(
    Object.fromEntries(
      Object.entries({ "word/document.xml": xml(body), ...parts }).map(([k, v]) => [k, strToU8(v)]),
    ),
  );
const run = (text: string, props = "") =>
  `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (...inner: string[]) => `<w:p>${inner.join("")}</w:p>`;
const cell = (...inner: string[]) => `<w:tc>${inner.join("")}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.join("")}</w:tr>`;
const table = (...rows: string[]) => `<w:tbl>${rows.join("")}</w:tbl>`;

function save(original: string, exported: string, edited: string) {
  const { bytes, lost } = mergeWord(word(original), word(exported), word(edited));
  const saved = strFromU8(unzipSync(bytes)["word/document.xml"] as Uint8Array);
  const doc = new DOMParser().parseFromString(saved, "application/xml");
  const paragraphs = [...doc.getElementsByTagName("w:p")].map((e) => e.textContent);
  return { saved, lost, paragraphs };
}

const NOTE = `<w:r><w:footnoteReference w:id="2"/></w:r>`;
const BOOKMARK = [`<w:bookmarkStart w:id="1" w:name="here"/>`, `<w:bookmarkEnd w:id="1"/>`];
const COMMENT = [
  `<w:commentRangeStart w:id="0"/>`,
  `<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>`,
];
const FIELD = [
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>DATE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`,
  `<w:r><w:fldChar w:fldCharType="end"/></w:r>`,
];

test("a document saved unedited keeps its bytes, part by part", () => {
  const original = p(run("One"), NOTE);
  const { bytes, lost } = mergeWord(
    word(original, { "word/comments.xml": "<c/>", "custom.xml": "<mine/>" }),
    word(p(run("One")), { "word/comments.xml": "<other/>" }),
    word(p(run("One")), { "word/comments.xml": "<other/>" }),
  );
  const parts = unzipSync(bytes);
  expect(strFromU8(parts["word/document.xml"] as Uint8Array)).toBe(xml(original));
  expect(strFromU8(parts["word/comments.xml"] as Uint8Array)).toBe("<c/>");
  expect(strFromU8(parts["custom.xml"] as Uint8Array)).toBe("<mine/>");
  expect(lost).toEqual({});
});

test("formatting a paragraph keeps its note, comment, bookmark and field", () => {
  const marks = (inner: string) => [
    BOOKMARK[0] as string,
    COMMENT[0] as string,
    inner,
    COMMENT[1] as string,
    BOOKMARK[1] as string,
  ];
  const { saved, lost, paragraphs } = save(
    p(...marks(run("Some text")), FIELD[0] as string, run("today"), FIELD[1] as string, NOTE),
    p(run("Some text"), run("today")),
    p(run("Some text", "<w:b/>"), run("today", "<w:b/>")),
  );
  expect(lost).toEqual({});
  for (const mark of [
    "footnoteReference",
    "commentRangeStart",
    "commentReference",
    "bookmarkStart",
    "bookmarkEnd",
    "instrText",
  ])
    expect(saved.split(`<w:${mark}`), mark).toHaveLength(2);
  expect(saved).toContain("<w:b/>");
  expect(paragraphs.join()).toContain("Some text");
});

test("typed text goes where it was typed, and the paragraphs around stay as they were", () => {
  const around = p(run("Before"), NOTE);
  const { saved, lost, paragraphs } = save(
    around + p(run("Hello"), NOTE, run(" world")),
    p(run("Before")) + p(run("Hello"), run(" world")),
    p(run("Before")) + p(run("Hello"), run(" wide world")),
  );
  expect(lost).toEqual({});
  expect(saved.split("<w:footnoteReference")).toHaveLength(3);
  expect(paragraphs).toEqual(["Before", "Hello wide world"]);
});

test("a paragraph split in two and a new one keep the rest", () => {
  const { saved, lost, paragraphs } = save(
    p(run("One two"), NOTE) + p(run("Last")),
    p(run("One two")) + p(run("Last")),
    p(run("One")) + p(run(" two")) + p(run("New")) + p(run("Last")),
  );
  expect(paragraphs).toEqual(["One", " two", "New", "Last"]);
  expect(saved).toContain("<w:footnoteReference");
  expect(lost).toEqual({});
});

test("what the person deletes is gone, and is not told as lost", () => {
  const { saved, lost, paragraphs } = save(
    p(run("Stays")) + p(run("Goes"), NOTE),
    p(run("Stays")) + p(run("Goes")),
    p(run("Stays")),
  );
  expect(paragraphs).toEqual(["Stays"]);
  expect(saved).not.toContain("footnoteReference");
  expect(lost).toEqual({});
});

test("a changed cell leaves the other cells of its table as they were", () => {
  const { saved, lost, paragraphs } = save(
    table(row(cell(p(run("A"), NOTE)), cell(p(run("B"))))),
    table(row(cell(p(run("A"))), cell(p(run("B"))))),
    table(row(cell(p(run("A"))), cell(p(run("Bee"))))),
  );
  expect(paragraphs).toEqual(["A", "Bee"]);
  expect(saved).toContain("<w:footnoteReference");
  expect(lost).toEqual({});
});

test("a content control around paragraphs stays, though the engine leaves it out", () => {
  const { saved, lost, paragraphs } = save(
    `<w:sdt><w:sdtPr/><w:sdtContent>${p(run("Contents"))}</w:sdtContent></w:sdt>${p(run("Text"))}`,
    p(run("Contents")) + p(run("Text")),
    p(run("Contents")) + p(run("Texts")),
  );
  expect(saved).toContain("<w:sdtContent>");
  expect(paragraphs).toEqual(["Contents", "Texts"]);
  expect(lost).toEqual({});
});

test("a document that cannot be compared is the engine's, and what it loses is told", () => {
  const { lost, paragraphs } = save(
    p(run("One"), NOTE) + p(run("Two")),
    p(run("One")),
    p(run("One!")),
  );
  expect(paragraphs).toEqual(["One!"]);
  expect(lost).toEqual({ note: 1 });
});

test("parts the engine adds or changes are written, those it never knew stay", () => {
  const { bytes } = mergeWord(
    word(p(run("A")), { "word/styles.xml": "<old/>", "word/vbaProject.bin": "macro" }),
    word(p(run("A")), { "word/styles.xml": "<engine/>" }),
    word(p(run("A")), { "word/styles.xml": "<changed/>", "word/media/image1.png": "png" }),
  );
  const parts = unzipSync(bytes);
  expect(strFromU8(parts["word/styles.xml"] as Uint8Array)).toBe("<changed/>");
  expect(strFromU8(parts["word/vbaProject.bin"] as Uint8Array)).toBe("macro");
  expect(strFromU8(parts["word/media/image1.png"] as Uint8Array)).toBe("png");
});
