// Office files read as documents: what each format gives, the same for the same bytes, and files
// made to harm their reader, refused in time.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { ReadDocument, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { strToU8, zipSync } from "fflate";
import { expect, onTestFinished, test, vi } from "vitest";
import { foundCells } from "../client/found-cells.js";
import { officeDocument } from "../src/content/index.js";
import office from "../src/index.js";

const zip = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])));
const rels = (all: Record<string, string>, external = false) =>
  `<Relationships>${Object.entries(all)
    .map(
      ([id, target]) =>
        `<Relationship Id="${id}" Target="${target}"${external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("")}</Relationships>`;
const wp = (text: string, props = "", run = "") =>
  `<w:p><w:pPr>${props}</w:pPr><w:r><w:rPr>${run}</w:rPr><w:t>${text}</w:t></w:r></w:p>`;
const docx = (body: string, more: Record<string, string> = {}) =>
  zip({ "word/document.xml": `<w:document><w:body>${body}</w:body></w:document>`, ...more });
const odf = (kind: string, body: string, styles = "") =>
  zip({
    "content.xml": `<office:document-content><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:${kind}>${body}</office:${kind}></office:body></office:document-content>`,
  });
const reasonOf = (bytes: Uint8Array) => {
  try {
    officeDocument("file", bytes).markdown();
  } catch (e) {
    return (e as { reason?: string }).reason ?? e;
  }
  return undefined;
};

test("a Word document: sections by headings, lists, marks, links, tables, footnotes", () => {
  const bytes = docx(
    [
      wp("Before"),
      wp("Plan &amp; prices", '<w:pStyle w:val="Mine"/>'),
      wp("one", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
      wp("first", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'),
      wp("listed by its style", '<w:pStyle w:val="Listed"/>'),
      wp("strong", "", "<w:b/>") + wp("plain", "", '<w:b w:val="0"/>'),
      '<w:p><w:r><w:t>See </w:t></w:r><w:hyperlink r:id="r1"><w:r><w:t>it</w:t></w:r></w:hyperlink><w:hyperlink r:id="r2"><w:r><w:t> here</w:t></w:r></w:hyperlink></w:p>',
      "<w:p><w:del><w:r><w:t>gone</w:t></w:r></w:del><w:ins><w:r><w:t>new</w:t></w:r></w:ins></w:p>",
      `<w:tbl><w:tr><w:tc>${wp("a|b")}</w:tc><w:tc>${wp("c")}</w:tc></w:tr><w:tr><w:tc>${wp("d")}</w:tc></w:tr></w:tbl>`,
      `<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${wp("Q1")}</w:tc><w:tc>${wp("Q2")}</w:tc></w:tr></w:tbl>`,
      "<w:p><w:r><w:t>co</w:t><w:noBreakHyphen/><w:t>op</w:t></w:r></w:p>",
      `<w:p><w:r><w:t>out</w:t><w:drawing>${wp("box")}</w:drawing></w:r></w:p>`,
      wp("Second", '<w:outlineLvl w:val="1"/>'),
    ].join(""),
    {
      "word/styles.xml":
        '<w:styles><w:style w:styleId="H"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Mine"><w:basedOn w:val="H"/></w:style><w:style w:styleId="Listed"><w:numPr><w:numId w:val="2"/></w:numPr></w:style></w:styles>',
      "word/numbering.xml":
        '<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>',
      "word/_rels/document.xml.rels": rels(
        { r1: "https://example.com/?a=1&amp;b=2", r2: "javascript:alert(1)" },
        true,
      ),
      "word/footnotes.xml": `<w:footnotes><w:footnote>${wp("A note")}</w:footnote></w:footnotes>`,
    },
  );
  const document = officeDocument("offer.docx", bytes);
  expect(document.sections.map(({ key, title, level }) => [key, title, level])).toEqual([
    ["", "offer.docx", 0],
    ["plan-prices", "Plan & prices", 1],
    ["second", "Second", 2],
    ["footnotes", "Footnotes", 1],
  ]);
  const md = document.markdown("plan-prices");
  for (const line of [
    "# Plan & prices",
    "- one",
    "1. first",
    "2. listed by its style",
    "**strong**",
    "plain",
    "See [it](https://example.com/?a=1&b=2) here",
    "new",
    "| a\\|b | c |",
    "| d |  |",
    "| Q1 |  | Q2 |",
    "co\u2011op",
    "box",
    "out",
  ])
    expect(md.split("\n")).toContain(line);
  expect(md).not.toMatch(/gone|javascript/);
  expect(officeDocument("offer.docx", bytes).blocks()).toEqual(document.blocks());
  expect(new Set(document.blocks().map(({ _key }) => _key)).size).toBe(document.blocks().length);
});

const xlsx = (rows: string, more: Record<string, string> = {}, props = "") =>
  zip({
    "xl/workbook.xml": `<workbook>${props}<sheets><sheet name="Budget" r:id="r1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": rels({ r1: "worksheets/sheet1.xml" }),
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    ...more,
  });

test("the cells of a workbook that hold what was found, in the rows of its section", () => {
  const cell = (at: string, text: string) =>
    `<c r="${at}" t="inlineStr"><is><t>${text}</t></is></c>`;
  const rows =
    `<row r="1">${cell("A1", "Lamp")}</row>` +
    `<row r="3">${cell("A3", "Name")}${cell("AB3", "a lamp, a lamp")}</row>` +
    `<row r="5">${cell("B5", "Lamps of the roof")}</row>`;
  const bytes = xlsx(rows).slice().buffer as ArrayBuffer;
  const found = { pattern: "lamp", flags: "i", near: "lamps of the roof" };
  expect(foundCells({ bytes }, "Budget", [2, 9], found)).toEqual(["B5", "AB3"]);
  expect(foundCells({ bytes }, "Budget", [1, 1], found)).toEqual(["A1"]);
  expect(foundCells({ bytes }, "Gone", [1, 9], found)).toEqual([]);
  expect(foundCells({ bytes: new ArrayBuffer(4) }, "Budget", [1, 9], found)).toEqual([]);
});

test("a workbook: cells as they are shown, in parts of a hundred rows under the first", () => {
  const styles =
    '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[$-409]d mmm yyyy h:mm"/><numFmt numFmtId="165" formatCode="0.0&quot; days&quot;"/><numFmt numFmtId="166" formatCode="[Magenta]#,##0.00"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="10"/><xf numFmtId="165"/><xf numFmtId="20"/><xf numFmtId="166"/><xf numFmtId="46"/></cellXfs></styleSheet>';
  const cells =
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>When</t></is></c></row>' +
    '<row r="3"><c r="A3" s="1"><v>46023</v></c><c r="C3" s="2"><v>46023.4375</v></c><c r="D3" s="3"><v>0.285</v></c><c r="E3" s="4"><v>3</v></c><c r="F3" s="5"><v>0.5</v></c><c r="G3" t="b"><v>0</v></c><c r="H3"><f>A1+1</f></c><c r="I3" s="6"><v>1234.5</v></c><c r="J3" s="7"><v>1.25</v></c></row>';
  const more = {
    "xl/styles.xml": styles,
    "xl/sharedStrings.xml":
      "<sst><si><r><t>Wh</t></r><r><t>at</t></r><rPh><t>aid</t></rPh></si></sst>",
  };
  const document = officeDocument("a.xlsx", xlsx(cells, more));
  expect(document.sections).toEqual([
    {
      key: "budget",
      title: "Budget",
      level: 1,
      place: { sheet: "Budget", startRow: 1, endRow: 3 },
    },
  ]);
  expect(document.markdown()).toContain("| What | When |  |  |  |  |  |  |  |");
  expect(document.markdown()).toContain(
    "| 2026-01-01 | 2026-01-01 10:30 | 28.5% | 3 | 12:00 | FALSE | =A1+1 | 1234.5 | 30:00:00 |",
  );
  expect(
    officeDocument("a.xlsx", xlsx(cells, more, '<workbookPr date1904="1"/>')).markdown(),
  ).toContain("| 2030-01-02 |");

  const many = Array.from({ length: 251 }, (_, i) => `<row><c><v>${i + 1}</v></c></row>`).join("");
  const long = officeDocument("a.xlsx", xlsx(many));
  expect(long.sections.map(({ key, place }) => [key, place.startRow, place.endRow])).toEqual([
    ["budget", 1, 101],
    ["budget-102", 102, 201],
    ["budget-202", 202, 251],
  ]);
  expect(long.markdown("budget-202")).toMatch(/\| 1 \|\n\| --- \|\n\| 202 \|/);
});

test("a presentation: a section for each slide in its order, with its tables and notes", () => {
  const sp = (kind: string, text: string) =>
    `<p:sp><p:nvPr>${kind && `<p:ph type="${kind}"/>`}</p:nvPr><a:p><a:r><a:rPr b="1"/><a:t>${text}</a:t></a:r></a:p></p:sp>`;
  const document = officeDocument(
    "a.pptx",
    zip({
      "ppt/presentation.xml":
        '<p:presentation><p:sldIdLst><p:sldId r:id="b"/><p:sldId r:id="a"/></p:sldIdLst></p:presentation>',
      "ppt/_rels/presentation.xml.rels": rels({ a: "slides/slide1.xml", b: "slides/slide2.xml" }),
      "ppt/slides/slide1.xml": `<p:sld><a:tbl><a:tr><a:tc><a:p><a:r><a:t>x</a:t></a:r></a:p></a:tc></a:tr></a:tbl></p:sld>`,
      "ppt/slides/slide2.xml": `<p:sld>${sp("", "point")}${sp("title", "Plan")}${sp("sldNum", "7")}</p:sld>`,
      "ppt/slides/_rels/slide2.xml.rels": rels({ n: "../notesSlides/notesSlide1.xml" }),
      "ppt/notesSlides/notesSlide1.xml": `<p:notes>${sp("body", "say it")}${sp("sldNum", "7")}</p:notes>`,
    }),
  );
  expect(document.sections.map(({ title, place }) => [title, place.slide])).toEqual([
    ["Plan", 1],
    ["2", 2],
  ]);
  expect(document.markdown()).toBe("# Plan\n\n**point**\n\n> **say it**\n\n# 2\n\n| x |\n| --- |");
});

test("an OpenDocument text", () => {
  const document = officeDocument(
    "a.odt",
    odf(
      "text",
      '<text:tracked-changes><text:p>gone</text:p></text:tracked-changes><text:p text:style-name="P1">Offer</text:p><text:p>a<text:s text:c="999999999"/><text:span text:style-name="B">b<text:a xlink:href="https://example.com">c</text:a></text:span><office:annotation><text:p>no</text:p></office:annotation> d<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>note</text:p></text:note-body></text:note></text:p><text:h text:outline-level="2">Next</text:h><text:list text:style-name="N"><text:list-item><text:p>one</text:p></text:list-item></text:list><table:table><table:table-row><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table>',
      '<style:style style:name="P1" style:parent-style-name="Title"/><style:style style:name="B"><style:text-properties fo:font-weight="bold"/></style:style><text:list-style style:name="N"><text:list-level-style-number text:level="1"/></text:list-style>',
    ),
  );
  expect(document.markdown()).toBe(
    "# Offer\n\na **b[c](https://example.com)** d\n\n## Next\n\n1. one\n\n| x |\n| --- |\n\n# Footnotes\n\nnote",
  );
});

test("an OpenDocument spreadsheet and presentation", () => {
  const cell = (text: string, more = "") =>
    `<table:table-cell${more}><text:p>${text}</text:p></table:table-cell>`;
  const sheet = officeDocument(
    "a.ods",
    odf(
      "spreadsheet",
      `<table:table table:name="S"><table:table-row>${cell("h", ' table:number-columns-repeated="2"')}<table:table-cell table:number-columns-repeated="16000"/></table:table-row><table:table-row table:number-rows-repeated="3"><table:table-cell/></table:table-row><table:table-row>${cell("1 Jan", ' office:date-value="2026-01-01T00:00:00"')}</table:table-row><table:table-row table:number-rows-repeated="1048570"><table:table-cell/></table:table-row></table:table>`,
    ),
  );
  expect(sheet.sections[0]?.place).toEqual({ sheet: "S", startRow: 1, endRow: 5 });
  expect(sheet.markdown()).toBe("# S\n\n| h | h |\n| --- | --- |\n| 2026-01-01 |  |");
  const slides = officeDocument(
    "a.odp",
    odf(
      "presentation",
      '<draw:page><draw:frame presentation:class="title"><text:p>Plan</text:p></draw:frame><draw:frame><text:p>point</text:p></draw:frame><presentation:notes><text:p>say <text:page-number>1</text:page-number></text:p></presentation:notes></draw:page>',
    ),
  );
  expect(slides.markdown()).toBe("# Plan\n\npoint\n\n> say");
});

test("no document, and one with a password", () => {
  expect(reasonOf(strToU8("text"))).toBe("damaged");
  expect(reasonOf(zip({ "a.txt": "x" }))).toBe("damaged");
  expect(reasonOf(odf("drawing", "<draw:page/>"))).toBe("damaged");
  const old = new Uint8Array(600);
  old.set([0xd0, 0xcf, 0x11, 0xe0]);
  expect(reasonOf(old)).toBe("protected");
  expect(
    reasonOf(
      zip({
        "content.xml": "x",
        "META-INF/manifest.xml": "<manifest:encryption-data/>",
      }),
    ),
  ).toBe("protected");
});

const cellOf = (more: string) =>
  `<table:table table:name="S"><table:table-row table:number-rows-repeated="1000000"><table:table-cell${more}><text:p>x</text:p></table:table-cell></table:table-row></table:table>`;
test.each([
  ["a table of a million rows", odf("spreadsheet", cellOf(""))],
  [
    "a row of a billion cells",
    odf("spreadsheet", cellOf(' table:number-columns-repeated="1000000000"')),
  ],
  [
    "a string shared by all cells",
    xlsx(`<row>${'<c t="s"><v>0</v></c>'.repeat(10_000)}</row>`, {
      "xl/sharedStrings.xml": `<sst><si><t>${"x".repeat(50_000)}</t></si></sst>`,
    }),
  ],
  [
    "cells far apart",
    xlsx(
      Array.from({ length: 700 }, (_, i) => `<row><c r="${column(i)}1"><v>1</v></c></row>`).join(
        "",
      ),
    ),
  ],
  [
    "a long first row above many",
    xlsx(
      `<row><c t="str"><v>${"x".repeat(1_500_000)}</v></c></row>${"<row><c><v>1</v></c></row>".repeat(3000)}`,
    ),
  ],
  [
    "a link around many headings",
    odf(
      "text",
      `<text:p><text:a xlink:href="https://${"h".repeat(1900)}">${"<text:h>b</text:h>".repeat(2000)}</text:a></text:p>`,
    ),
  ],
  [
    "a long row repeated",
    odf(
      "spreadsheet",
      `<table:table table:name="S"><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="20000"><table:table-cell><text:p>${"x".repeat(5000)}</text:p></table:table-cell></table:table-row></table:table>`,
    ),
  ],
  [
    "a cell repeated without end, after others",
    odf(
      "spreadsheet",
      `<table:table table:name="S"><table:table-row><table:table-cell table:number-columns-repeated="1e20"/><table:table-cell table:number-columns-repeated="1e20"><text:p>x</text:p></table:table-cell></table:table-row></table:table>`,
    ),
  ],
  [
    "long paragraphs in a cell closed again and again",
    odf(
      "spreadsheet",
      `<table:table table:name="S"><table:table-row><table:table-cell>${`<text:p>${"x".repeat(400_000)}</text:p>`.repeat(4)}${"</table:table-cell>".repeat(3000)}</table:table-row></table:table>`,
    ),
  ],
  [
    "many sheets of long names",
    odf(
      "spreadsheet",
      Array.from(
        { length: 20_000 },
        (_, i) =>
          `<table:table table:name="${"n".repeat(300)}${i}"><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell></table:table-row></table:table>`,
      ).join(""),
    ),
  ],
  ["a run of backslashes", docx(wp(`${"\\".repeat(200_000)}.`))],
  ["tables in tables", docx("<w:tbl><w:tr><w:tc>".repeat(20_000))],
  ["too many paragraphs", docx("<w:p/>".repeat(300_000))],
  ["one part shown as every slide", manySlides()],
  ["a line of signs to escape", docx(wp("*_[`".repeat(490_000)))],
])("%s is refused in time", (_name, bytes) => {
  const start = performance.now();
  expect(reasonOf(bytes)).toBe("too-large");
  expect(performance.now() - start).toBeLessThan(5000);
});

function column(i: number): string {
  let name = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
function manySlides(): Uint8Array {
  return zip({
    "ppt/presentation.xml": '<p:sldId r:id="a"/>'.repeat(50_000),
    "ppt/_rels/presentation.xml.rels": rels({ a: "slides/slide1.xml" }),
    "ppt/slides/slide1.xml": `<p:sld><a:p><a:r><a:t>${"x".repeat(1000)}</a:t></a:r></a:p></p:sld>`,
  });
}

test("a sheet's long name is cut, and a link's address too long for a page is dropped", () => {
  const rows = "<row><c><v>1</v></c></row>".repeat(5000);
  const bytes = zip({
    "xl/workbook.xml": `<sheet name="${"n".repeat(1_000_000)}" r:id="r1"/>`,
    "xl/_rels/workbook.xml.rels": rels({ r1: "s.xml" }),
    "xl/s.xml": rows,
  });
  const document = officeDocument("a", bytes);
  expect(document.sections[0]?.place.sheet).toHaveLength(300);
  expect(
    officeDocument(
      "a",
      odf(
        "text",
        `<text:p><text:a xlink:href="https://${"h".repeat(1_000_000)}">b</text:a></text:p>`,
      ),
    ).markdown(),
  ).toBe("b");
});

test("what the limits say is read", () => {
  // the limits on size alone: the clock stands still, or a slow machine reaches the one on time
  const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now());
  onTestFinished(() => clock.mockRestore());
  const cells = `<row>${"<c><v>12</v></c>".repeat(10)}</row>`.repeat(15_000);
  expect(officeDocument("a", xlsx(cells)).sections).toHaveLength(150);
  const strings = {
    "xl/sharedStrings.xml": `<sst>${`<si><t>${"x".repeat(1200)}</t></si>`.repeat(1000)}</sst>`,
  };
  const shared = Array.from({ length: 1000 }, (_, i) => `<row><c t="s"><v>${i}</v></c></row>`).join(
    "",
  );
  expect(officeDocument("a", xlsx(shared, strings)).sections).toHaveLength(10);
  const row = `<table:table-row>${"<table:table-cell><text:p>x</text:p></table:table-cell>".repeat(10)}</table:table-row>`;
  const wide = `<table:table-row><table:table-cell><text:p>${"x".repeat(1100)}</text:p></table:table-cell></table:table-row>`;
  for (const rows of [row.repeat(15_000), wide.repeat(1700)])
    expect(
      officeDocument("a", odf("spreadsheet", `<table:table table:name="S">${rows}</table:table>`))
        .sections.length,
    ).toBeGreaterThan(10);
  // 12 MB of content, most of it styles
  const text = `<text:p text:style-name="${"P".repeat(600)}">word</text:p>`.repeat(18_000);
  expect(officeDocument("a", odf("text", text)).sections).toHaveLength(1);
}, 30_000);

test("a date is read as far as a date goes", () => {
  const cell = (date: string, after: string) =>
    odf(
      "spreadsheet",
      `<table:table table:name="S"><table:table-row><table:table-cell office:date-value="${date}">${after}</table:table-row></table:table>`,
    );
  const from = performance.now();
  for (const file of [
    cell("1".repeat(1_900_000), "</table:table-cell>".repeat(20_000)),
    cell(`${" 00:00:00".repeat(100_000)}\n`, "</table:table-cell>"),
  ])
    expect(officeDocument("a", file).markdown().length).toBeLessThan(1_000_000);
  expect(performance.now() - from).toBeLessThan(3000);
});

test("styles based on each other, and lists in lists, end", () => {
  const loop = Array.from(
    { length: 5000 },
    (_, i) => `<w:style w:styleId="s${i}"><w:basedOn w:val="s${(i + 1) % 5000}"/></w:style>`,
  ).join("");
  expect(
    officeDocument(
      "a",
      docx(wp("x", '<w:pStyle w:val="s1"/>'), { "word/styles.xml": loop }),
    ).markdown(),
  ).toBe("x");
  const deep = `${"<text:list>".repeat(20_000)}<text:p>x</text:p>${"</text:list>".repeat(20_000)}`;
  expect(officeDocument("a", odf("text", deep)).markdown()).toMatch(/^\s*- x$/);
});

test("the largest documents that are read are turned into Markdown in time", () => {
  const start = performance.now();
  const text = officeDocument("a", docx(wp("some words of a paragraph").repeat(60_000)));
  expect(text.markdown().length).toBeGreaterThan(1_500_000);
  expect(performance.now() - start).toBeLessThan(10_000);
}, 30_000);

test("an application's agent reads an Office file as Markdown", async () => {
  const files = withServer(filesRuntime, filesServer);
  const app = await testApplication([l10n, workbench, files, office], { owner: "alice" });
  // biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
  const run = app.run as (command: { id: string }, args?: object) => Promise<any>;
  const uri = "resource://notes/offer.docx";
  await run(WriteFile, { uri, base64: Buffer.from(docx(wp("Hello"))).toString("base64") });
  expect(await run(ReadDocument, { uri })).toMatchObject({ markdown: "Hello" });
}, 60_000);
