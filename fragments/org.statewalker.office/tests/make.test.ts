// Excel workbooks and PowerPoint presentations made from Markdown: read again by this fragment's
// own reader, and their parts looked at where a reader says nothing of them.

import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "vitest";
import { officeDocument } from "../src/content/index.js";
import { excelOf, makeExcel } from "../src/make/excel.js";
import { makePowerPoint } from "../src/make/powerpoint.js";
import { blocksOf } from "../src/make/text.js";

const none = async () => undefined;
const partsOf = (bytes: Uint8Array) =>
  Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));
const markdownOf = (name: string, bytes: Uint8Array) => officeDocument(name, bytes).markdown();
const titles = (bytes: Uint8Array) => officeDocument("x.pptx", bytes).sections.map((s) => s.title);

const OFFERS = `# Offers

Three came in.

## Prices

| Name | Price | Share | From | Code |
| --- | ---: | --- | --- | --- |
| Acme | 12.50 | 12.5% | 2026-03-01 | 007 |
| [Bolt](https://bolt.example/?a=1&b=2) | -3 | 100% | 2026-02-30 | =1+1 |

## Dates: when/what?

| When |
| --- |
| 1,200 |
`;

test("a workbook has a sheet for each table, named by its heading, with values as such", () => {
  const { bytes, left } = makeExcel(OFFERS);
  expect(left).toEqual(["the text outside the tables"]);
  const read = markdownOf("x.xlsx", bytes);
  expect(read).toContain("# Prices");
  expect(read).toContain("# Dates when what");
  expect(read).toContain("2026-03-01");
  const sheet = partsOf(bytes)["xl/worksheets/sheet1.xml"] as string;
  expect(sheet).toMatch(/<c r="B2" s="9"><v>12\.50<\/v>/);
  expect(sheet).toMatch(/<c r="C2" s="8"><v>0\.125<\/v>/);
  expect(sheet).toMatch(/<c r="D2" s="4"><v>46082<\/v>/);
  // what is no number, or no day, stays the text it is
  for (const text of ["007", "2026-02-30", "=1+1"])
    expect(sheet).toContain(`<t xml:space="preserve">${text}</t>`);
  expect(sheet).not.toContain("<f>");
  expect(sheet).toContain('<hyperlink ref="A3" r:id="rId1"/>');
  expect(partsOf(bytes)["xl/worksheets/_rels/sheet1.xml.rels"]).toContain("?a=1&amp;b=2");
  expect(partsOf(bytes)["xl/worksheets/sheet2.xml"]).toContain(">1,200<");
});

test("sheets have names Excel takes, each its own", () => {
  const table = "| a |\n| --- |\n| b |\n";
  const long = "A very long heading that Excel would refuse";
  const text = `${table}\n# History\n\n${table}\n# ${long}\n\n${table}\n${table}`;
  const names = [
    ...(partsOf(makeExcel(text).bytes)["xl/workbook.xml"] as string).matchAll(
      /<sheet name="([^"]*)"/g,
    ),
  ].map(([, name]) => name);
  expect(names).toHaveLength(4);
  expect(names.slice(0, 2)).toEqual(["Sheet 1", "Sheet 2"]);
  expect(new Set(names).size).toBe(4);
  for (const name of names) expect(name?.length).toBeLessThanOrEqual(31);
});

test("a text without tables is a sheet of its lines", () => {
  const { bytes, left } = makeExcel("# Plan\n\nFirst this.\n\n- one\n  - two\n");
  expect(left).toEqual([]);
  const read = markdownOf("x.xlsx", bytes);
  for (const text of ["# Plan", "First this.", "• one", "• two"]) expect(read).toContain(text);
});

test("a presentation has a title page and a slide for each heading", async () => {
  const text = `${OFFERS}\n---\n\n### Next\n\n1. **Ask** [them](https://a.example)\n2. Decide\n`;
  const { bytes, left } = await makePowerPoint(text, none);
  expect(left).toEqual(["the links in tables"]);
  expect(titles(bytes)).toEqual(["Offers", "Prices", "Dates: when/what?", "4"]);
  const read = markdownOf("x.pptx", bytes);
  expect(read).toContain("Three came in.");
  expect(read).toMatch(/\| Acme +\| 12\.50/);
  expect(read).toContain("[them](https://a.example)");
  expect(partsOf(bytes)["ppt/slides/slide4.xml"]).toContain('startAt="2"');
});

test("what does not fit on a slide goes on on the next one, and nothing is lost", async () => {
  const words = Array.from({ length: 900 }, (_, i) => `word${i}`);
  const items = Array.from({ length: 40 }, (_, i) => `- item${i}`);
  const rows = Array.from({ length: 60 }, (_, i) => `| row${i} | ${i} |`);
  const text = `# T\n\n## Long\n\n${words.join(" ")}\n\n## List\n\n${items.join("\n")}\n\n## Table\n\n| Name | N |\n| --- | --- |\n${rows.join("\n")}\n`;
  const { bytes } = await makePowerPoint(text, none);
  const read = markdownOf("x.pptx", bytes);
  const found = (what: RegExp) => [...read.matchAll(what)].map(([m]) => m);
  expect(found(/\bword\d+\b/g)).toEqual(words);
  expect(found(/\bitem\d+\b/g)).toHaveLength(40);
  expect(found(/\brow\d+\b/g)).toHaveLength(60);
  const names = titles(bytes);
  for (const name of ["Long", "List", "Table"])
    expect(names.filter((n) => n === name).length, name).toBeGreaterThan(1);
  // each part of the table has its head
  expect(found(/\bName\b/g)).toHaveLength(names.filter((n) => n === "Table").length);
});

test("pictures are on slides, and one that is not there is told", async () => {
  const png = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGNgYGD4DwABBAEAfbLI3wAAAABJRU5ErkJggg==",
    ),
    (c) => c.charCodeAt(0),
  );
  const { bytes, left } = await makePowerPoint(
    "## See\n\n![A dot](a.png)\n\n![Gone](b.png)\n",
    async (src) => (src === "a.png" ? png : undefined),
  );
  expect(left).toEqual(["the picture b.png (not found)"]);
  const parts = partsOf(bytes);
  expect(Object.keys(parts).filter((p) => p.includes("media/"))).toHaveLength(1);
  expect(parts["ppt/slides/slide1.xml"]).toContain('descr="A dot"');
  expect(parts["ppt/slides/slide1.xml"]).toContain("[Gone]");
});

test("a table wider than a slide keeps the columns that can be read, and says so", async () => {
  const row = (cell: (i: number) => string) =>
    `|${Array.from({ length: 60 }, (_, i) => cell(i)).join("|")}|\n`;
  const table = row((i) => `c${i}`) + row(() => "---") + row((i) => (i ? `${i}` : "x".repeat(80)));
  const { bytes, left } = await makePowerPoint(`## Load\n\n${table}`, none);
  expect(left).toEqual(["the columns of a table past the first 28"]);
  const slide = partsOf(bytes)["ppt/slides/slide1.xml"] as string;
  expect(slide.match(/<a:gridCol /g)).toHaveLength(28);
  expect(slide).not.toMatch(/Infinity|NaN|"-\d/);
});

test("the pictures and links of titles are shown or told", async () => {
  const seen: string[] = [];
  const text =
    "# ![logo](logo.png) Product\n\n## [Chart](https://a.example) ![pic](chart.png)\n\nText\n";
  const { left } = await makePowerPoint(text, async (src) => {
    seen.push(src);
    return undefined;
  });
  expect(seen).toEqual(["chart.png"]);
  expect(left).toEqual([
    "the picture logo.png (in the title)",
    "the links in titles",
    "the picture chart.png (not found)",
  ]);
});

test("an address longer than Excel takes is left out, its words stay", () => {
  const { bytes, left } = makeExcel(
    `| A |\n| --- |\n| [l](https://e.example/${"a".repeat(3000)}) |\n`,
  );
  expect(left).toEqual(["a link longer than Excel takes"]);
  const sheet = partsOf(bytes)["xl/worksheets/sheet1.xml"] as string;
  expect(sheet).toContain(">l<");
  expect(sheet).not.toContain("<hyperlink");
});

test("an empty text makes files that open", async () => {
  expect(blocksOf(" ")).toEqual([]);
  expect(partsOf(makeExcel(" ").bytes)["xl/workbook.xml"]).toContain("Sheet 1");
  expect(titles((await makePowerPoint(" ", none)).bytes)).toEqual(["1"]);
});

test("a table of more rows than a call takes arguments becomes a sheet", () => {
  const rows = Array.from({ length: 200_000 }, () => ["x"]);
  expect(excelOf([{ name: "long", columns: [{ name: "a" }], rows }]).length).toBeGreaterThan(1000);
}, 60_000);
