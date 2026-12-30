// A Word document changed by its text: only what an edit names is written, the rest stays byte for
// byte, and what would be lost is told.

import type { DocumentEdit } from "@statewalker/system.files/api";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { expect, test } from "vitest";
import { officeDocument } from "../src/content/index.js";
import { editWord, makeWord } from "../src/word/edit.js";
import { treeOf } from "../src/word/tree.js";

const r = (text: string, look = "") =>
  `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (inner: string, look = "") =>
  `<w:p w:rsidR="00AB">${look && `<w:pPr>${look}</w:pPr>`}${inner}</w:p>`;
const head = (text: string, level = 1) => p(r(text), `<w:pStyle w:val="Titre${level}"/>`);
const item = (text: string, num = 7, level = 0) =>
  p(r(text), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr>`);
const tc = (inner: string, look = "") =>
  `<w:tc>${look && `<w:tcPr>${look}</w:tcPr>`}${inner}</w:tc>`;
const tbl = (...rows: string[][]) =>
  `<w:tbl><w:tblPr><w:tblStyle w:val="Mine"/></w:tblPr>${rows.map((cells) => `<w:tr>${cells.join("")}</w:tr>`).join("")}</w:tbl>`;
const field = (code: string, shown: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r(shown)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const note = '<w:r><w:footnoteReference w:id="2"/></w:r>';

const SECTION = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>';
const styles = `<w:styles xmlns:w="w"><w:style w:type="paragraph" w:default="1" w:styleId="Std"><w:name w:val="Normal"/></w:style>${[1, 2].map((n) => `<w:style w:type="paragraph" w:styleId="Titre${n}"><w:name w:val="heading ${n}"/></w:style>`).join("")}</w:styles>`;
const numbering = `<w:numbering xmlns:w="w"><w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num></w:numbering>`;
const wrap = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<w:document xmlns:w="w" xmlns:r="r"><w:body>${body}${SECTION}</w:body></w:document>`;
const docx = (body: string, more: Record<string, string> = {}) =>
  zipSync(
    Object.fromEntries(
      Object.entries({
        "[Content_Types].xml":
          '<Types><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="x"/></Types>',
        "word/document.xml": wrap(body),
        "word/styles.xml": styles,
        "word/numbering.xml": numbering,
        "word/_rels/document.xml.rels":
          '<Relationships><Relationship Id="rId1" Type="s" Target="styles.xml"/></Relationships>',
        "customXml/item1.xml": "<kept/>",
        ...more,
      }).map(([name, xml]) => [name, strToU8(xml)]),
    ),
  );

/** The body after `edits`, with the file's other parts and what is read of it. */
async function run(bytes: Uint8Array, edits: DocumentEdit[], pictures = {}) {
  const made = await editWord("doc.docx", bytes, edits, async (src) => pictures[src as never]);
  const parts = Object.fromEntries(
    Object.entries(unzipSync(made.bytes)).map(([name, part]) => [
      name,
      strFromU8(part, /media/.test(name)),
    ]),
  );
  // each part written is well formed
  for (const [name, xml] of Object.entries(parts))
    if (/\.(xml|rels)$/.test(name)) treeOf(xml, () => {});
  const xml = parts["word/document.xml"] as string;
  const all = wrap("\0").split(`\0${SECTION}`) as [string, string];
  return {
    ...made,
    parts,
    xml,
    body: xml.startsWith(all[0]) ? xml.slice(all[0].length, xml.lastIndexOf(SECTION)) : xml,
    markdown: officeDocument("doc.docx", made.bytes).markdown(),
  };
}
const refusal = async (bytes: Uint8Array, ...edits: DocumentEdit[]) => {
  const e = await editWord("doc.docx", bytes, edits, async () => undefined).then(
    () => "changed",
    (e: unknown) => e as { code?: string; data?: object },
  );
  return typeof e === "string" ? e : e.code ? { code: e.code, ...e.data } : e;
};

test("words are replaced where they are, and nothing else is written", async () => {
  const rest = p(r("Second &amp; last"));
  const bytes = docx(
    p(`${r("The price is ", "<w:b/>")}${r("five", "<w:i/>")}${note}${r(" euros", "<w:b/>")}`) +
      rest,
  );
  const { body, parts, places } = await run(bytes, [
    { do: "replace", old: "The price is five euros", new: "The new price is six euros" },
  ]);
  expect(body).toBe(
    p(`${r("The new price is ", "<w:b/>")}${r("six", "<w:i/>")}${note}${r(" euros", "<w:b/>")}`) +
      rest,
  );
  const before = unzipSync(bytes);
  for (const [name, part] of Object.entries(parts))
    if (name !== "word/document.xml")
      expect(part, name).toBe(strFromU8(before[name] as Uint8Array));
  expect(places).toEqual([
    {
      edit: 1,
      where: "doc.docx",
      before: "The price is five euros",
      after: "The new price is six euros",
    },
  ]);
});

test("words written with signs of XML, tabs, line ends and other spaces", async () => {
  const tab = `<w:p><w:r><w:t>A &lt;b&gt; &#38;</w:t><w:tab/><w:t>c</w:t></w:r></w:p>`;
  const { body } = await run(docx(tab + p(r("l’avis\u00a0: “non”"))), [
    { do: "replace", old: "&\tc", new: "& d\ne <f>" },
    { do: "replace", old: `l'avis : "non"`, new: `l'avis : "oui"` },
  ]);
  expect(body).toContain(
    `<w:p><w:r><w:t>A &lt;b&gt; &#38;</w:t><w:t xml:space="preserve"> d</w:t>`,
  );
  expect(body).toContain(`<w:br/><w:t xml:space="preserve">e &lt;f&gt;</w:t>`);
  expect(body).toContain(p(r("l’avis\u00a0: “oui”")));
});

test("words that are not there, or in several places, change nothing", async () => {
  const bytes = docx(head("One") + p(r("same")) + head("Two") + p(r("same and same")));
  expect(await refusal(bytes, { do: "replace", old: "other", new: "" })).toEqual({
    code: "not-there",
    edit: 1,
  });
  expect(await refusal(bytes, { do: "replace", old: "same", new: "x" })).toEqual({
    code: "several-there",
    edit: 1,
    count: 3,
  });
  expect(await refusal(bytes, { do: "replace", section: "none", old: "same", new: "x" })).toEqual({
    code: "edit-section",
    edit: 1,
    section: "none",
  });
  const all = await run(bytes, [{ do: "replace", old: "same", new: "x", all: true }]);
  expect(all.markdown).toBe("# One\n\nx\n\n# Two\n\nx and x");
  const one = await run(bytes, [{ do: "replace", section: "one", old: "**same**", new: "x" }]);
  expect(one.markdown).toBe("# One\n\nx\n\n# Two\n\nsame and same");
});

test("what Word works out is not changed, and is no second place of the same words", async () => {
  const toc = p(field("TOC \\o", "Prices 3"));
  const bytes = docx(toc + head("Prices") + p(r("See page ") + field("PAGEREF x", "3") + r(".")));
  const { body } = await run(bytes, [
    { do: "replace", old: "Prices", new: "Costs" },
    { do: "replace", section: "prices", old: "See page 3.", new: "Look at page 3 now." },
  ]);
  expect(body).toBe(
    toc + head("Costs") + p(r("Look at page ") + field("PAGEREF x", "3") + r(" now.")),
  );
  const refused = await refusal(bytes, { do: "replace", old: "page 3", new: "page 4" });
  expect(refused).toMatchObject({ code: "cannot-change", what: expect.stringContaining("field") });
});

test("a content control is filled in; one that shows data or is locked is not changed", async () => {
  const control = (properties: string, look = "") =>
    `<w:sdt><w:sdtPr>${properties}</w:sdtPr><w:sdtContent>${r("Click here", look)}</w:sdtContent></w:sdt>`;
  const edit: DocumentEdit = { do: "replace", old: "Click here", new: "Anna" };
  const { body } = await run(
    docx(p(control("<w:showingPlcHdr/><w:text/>", '<w:rStyle w:val="Pl"/>'))),
    [edit],
  );
  expect(body).toBe(
    p(control("<w:text/>", "<x/>").replace("<x/>", "")).replace("Click here", "Anna"),
  );
  for (const properties of ['<w:dataBinding w:xpath="x"/>', '<w:lock w:val="sdtContentLocked"/>'])
    expect(await refusal(docx(p(control(properties))), edit)).toMatchObject({
      code: "cannot-change",
    });
});

test("a paragraph is taken out by its whole text; what is in it besides words is told first", async () => {
  const bytes = docx(p(r("keep")) + p(r("gone") + note) + p(r("after")));
  expect(await refusal(bytes, { do: "remove", paragraph: "gon" })).toMatchObject({
    code: "not-there",
  });
  expect(await refusal(bytes, { do: "remove", paragraph: "gone" })).toEqual({
    code: "would-lose",
    edit: 1,
    what: "1 footnote",
  });
  const { body } = await run(bytes, [{ do: "remove", paragraph: "gone", lose: true }]);
  expect(body).toBe(p(r("keep")) + p(r("after")));
});

test("a paragraph taken out leaves what goes on around it", async () => {
  const start = '<w:bookmarkStart w:id="4" w:name="here"/>';
  const end = '<w:bookmarkEnd w:id="4"/>';
  const break_ = '<w:sectPr><w:type w:val="oddPage"/></w:sectPr>';
  const bytes = docx(p(start + r("a")) + p(r("b") + end, break_) + tbl([tc(p(r("only")))]));
  const { body } = await run(bytes, [
    { do: "remove", paragraph: "b" },
    { do: "remove", paragraph: "only" },
  ]);
  expect(body).toBe(
    `${p(start + r("a"))}${end}<w:p><w:pPr>${break_}</w:pPr></w:p>${tbl([tc("<w:p></w:p>")])}`,
  );
  // a field that begins in one paragraph and ends in another
  const [begins, ends] = field("TOC", "x").split("</w:r><w:r><w:t") as [string, string];
  const toc = docx(p(`${begins}</w:r>${r("first")}`) + p(`<w:r><w:t${ends}`));
  expect(await refusal(toc, { do: "remove", paragraph: "first", lose: true })).toMatchObject({
    code: "cannot-change",
  });
});

test("text is added in the look of the document, and lists go on", async () => {
  const look = '<w:jc w:val="both"/>';
  const font = '<w:rFonts w:ascii="Garamond"/>';
  const bytes = docx(
    head("Plan") +
      p(r("Some text here", `${font}<w:b/>`), look) +
      item("first") +
      item("last") +
      head("End") +
      p(r("bye")),
  );
  const { body, parts, markdown } = await run(bytes, [
    { do: "add", after: "first", markdown: "- between\n  - deeper" },
    {
      do: "add",
      section: "plan",
      markdown: "## Next\n\nMore **bold** [here](https://a.b/?x=1&y=2)\n\n1. one\n2. two",
    },
    { do: "add", section: "next", markdown: "The end" },
    { do: "add", before: "bye", markdown: "> said" },
  ]);
  expect(markdown).toBe(
    "# Plan\n\nSome text here\n\n- first\n- between\n   - deeper\n- last\n\n## Next\n\nMore **bold** [here](https://a.b/?x=1&y=2)\n\n1. one\n2. two\n\nThe end\n\n# End\n\nsaid\n\nbye".replace(
      "Some text here",
      "**Some text here**",
    ),
  );
  expect(body).toContain(
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">deeper</w:t></w:r></w:p>`,
  );
  expect(body).toContain(
    `<w:p><w:pPr>${look}</w:pPr><w:r><w:rPr>${font}</w:rPr><w:t xml:space="preserve">The end</w:t></w:r></w:p>`,
  );
  // the document's own heading style, whatever its id
  expect(body).toContain('<w:pStyle w:val="Titre2"/>');
  expect(parts["word/styles.xml"]).toContain('<w:name w:val="Quote"/><w:basedOn w:val="Std"/>');
  expect(parts["word/numbering.xml"]).toMatch(
    /<w:abstractNum w:abstractNumId="4">.*<w:num w:numId="7">.*<w:num w:numId="8">/,
  );
  expect(parts["word/_rels/document.xml.rels"]).toContain(
    'Target="https://a.b/?x=1&amp;y=2" TargetMode="External"',
  );
});

test("text added at the end of a section with a break is before it; tables stay apart", async () => {
  const break_ = '<w:sectPr><w:type w:val="oddPage"/></w:sectPr>';
  const bytes = docx(p(r("end"), `<w:jc w:val="center"/>${break_}`) + tbl([tc(p(r("x")))]));
  const { body } = await run(bytes, [
    { do: "add", after: "end", markdown: "more" },
    { do: "add", after: "x", markdown: "| a |\n|---|\n| b |" },
  ]);
  expect(body).toMatch(/^.*end.*more.*oddPage.*Mine.*<\/w:tbl><w:p\/><w:tbl>.*<\/w:tbl><w:p\/>$/);
  expect(body.match(/oddPage/g)).toHaveLength(1);
});

test("a cell has another text, and keeps its look", async () => {
  const cell = tc(p(r("10", "<w:b/>"), '<w:jc w:val="right"/>'), '<w:shd w:fill="FF0000"/>');
  const empty = tc("<w:p/>");
  const bytes = docx(
    tbl(
      [tc(p(r("Name")), '<w:gridSpan w:val="2"/>'), tc(p(r("Sum")))],
      [tc(p(r("a"))), empty, cell],
      [tc("<w:p/>", "<w:vMerge/>"), tc(p(r("b"))), tc(p(r("two")) + p(r("lines") + note))],
    ),
  );
  const { body, markdown, places } = await run(bytes, [
    { do: "set-cell", row: 2, column: 3, text: "12" },
    { do: "set-cell", row: 2, column: 2, text: "new & old" },
    { do: "set-cell", row: 3, column: 3, text: "one", lose: true },
  ]);
  expect(body).toContain(cell.replace("10", "12"));
  expect(markdown).toContain("| a | new & old | **12** |");
  expect(markdown).toContain("|  | b | one |");
  expect(places[0]).toEqual({
    edit: 1,
    where: "doc.docx: row 2, column 3",
    before: "10",
    after: "12",
  });
  expect(await refusal(bytes, { do: "set-cell", row: 3, column: 3, text: "one" })).toMatchObject({
    code: "would-lose",
    what: "1 footnote",
  });
  for (const [row, column] of [
    [1, 2],
    [3, 1],
    [9, 1],
  ] as const)
    expect(await refusal(bytes, { do: "set-cell", row, column, text: "x" })).toMatchObject({
      code: "no-cell",
    });
  const taken = await run(bytes, [{ do: "remove-table", table: 1, lose: true }]);
  expect(taken.body).toBe("<w:p></w:p>");
});

test("the words of notes are replaced in their part", async () => {
  const bytes = docx(p(r("text") + note), {
    "word/footnotes.xml": `<w:footnotes xmlns:w="w"><w:footnote w:id="2">${p(r("An old note"))}</w:footnote></w:footnotes>`,
  });
  const { parts } = await run(bytes, [{ do: "replace", old: "old", new: "new" }]);
  expect(parts["word/footnotes.xml"]).toContain("An new note");
  expect(await refusal(bytes, { do: "add", section: "footnotes", markdown: "x" })).toMatchObject({
    code: "cannot-change",
  });
});

test("a section taken out is none, though another is in its place", async () => {
  const bytes = docx(head("A") + head("B") + p(r("b")));
  expect(
    await refusal(
      bytes,
      { do: "remove", paragraph: "A" },
      { do: "add", section: "a", markdown: "x" },
    ),
  ).toEqual({ code: "edit-section", edit: 2, section: "a" });
});

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGNgYGD4DwABBAEAfbLI3wAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

test("a document made from Markdown says the same", async () => {
  const markdown =
    "# Report\n\nSee [the table](#the-table) and **bold *both***.\n\n- one\n  1. inner\n- two\n\n## The table\n\n| A | B |\n| --- | --- |\n| 1 | [x](https://a.b) |\n\n![A dot](dot.png)\n\n![Gone](gone.png)\n\n```\ncode  here\n```";
  const { bytes, left } = await makeWord("r.docx", markdown, async (src) =>
    src === "dot.png" ? PNG : undefined,
  );
  const document = officeDocument("r.docx", bytes);
  expect(document.markdown()).toBe(
    "# Report\n\nSee the table and **bold _both_**.\n\n- one\n   1. inner\n- two\n\n## The table\n\n| **A** | **B** |\n| --- | --- |\n| 1 | [x](https://a.b) |\n\n[Gone]\n\ncode  here",
  );
  expect(left).toEqual(["the picture gone.png (not found)"]);
  const parts = unzipSync(bytes);
  expect(parts["word/media/image1.png"]).toEqual(PNG);
  const xml = strFromU8(parts["word/document.xml"] as Uint8Array);
  expect(xml).toContain('<w:hyperlink w:anchor="heading_2">');
  expect(xml).toContain('w:name="heading_2"');
  expect(strFromU8(parts["[Content_Types].xml"] as Uint8Array)).toMatch(
    /Extension="png".*<Override/,
  );
});

test("what goes besides words is told where it was allowed to go", async () => {
  const picture =
    '<w:r><w:drawing><a:graphic xmlns:a="a"><pic:pic xmlns:pic="p"/></a:graphic></w:drawing></w:r>';
  const inner = tbl([tc(p(r("inner data")))]);
  const bytes = docx(p(r("gone") + picture) + tbl([tc(p(r("a")) + inner + p(""))]) + p(r("end")));
  const { places } = await editWord(
    "doc.docx",
    bytes,
    [
      { do: "remove", paragraph: "gone", lose: true },
      { do: "set-cell", row: 1, column: 1, text: "b", lose: true },
    ],
    async () => undefined,
  );
  expect(places.map(({ lost }) => lost)).toEqual(["1 picture", "1 table"]);
});

test("new words given with signs of Markdown are written whole, or not at all", async () => {
  const bytes = docx(p(r("Status", "<w:b/>") + r(": open")));
  const old = "**Status**: open";
  const { body } = await run(bytes, [{ do: "replace", old, new: "**Status**: a*b & closed" }]);
  expect(body).toContain("a*b &amp; closed");
  for (const next of ["**Status**: <unknown> & a*b", "---", "![logo](a.png)"])
    expect(await refusal(bytes, { do: "replace", old, new: next })).toMatchObject({
      code: "cannot-change",
    });
});

test("a cell gets the letters it is given, those that look alike too", async () => {
  const { body } = await run(docx(tbl([tc(p(r("it's")))])), [
    { do: "set-cell", row: 1, column: 1, text: "it\u2019s" },
  ]);
  expect(body).toContain("it\u2019s");
});

test("a page break is not taken out as a line end", async () => {
  const bytes = docx(p(`${r("Intro")}<w:r><w:br w:type="page"/></w:r>${r("Chapter")}`));
  expect(
    await refusal(bytes, { do: "replace", old: "Intro\nChapter", new: "Intro Chapter" }),
  ).toMatchObject({ code: "cannot-change" });
  const { body } = await run(bytes, [
    { do: "replace", old: "Intro\nChapter", new: "In\nChapters" },
  ]);
  expect(body).toContain('<w:br w:type="page"/>');
});

test("a numbered list goes on after what stands between its items", async () => {
  for (const markdown of [
    "1. a\n\ntext\n\n2. b\n3. c",
    "1. Step\n\n   ```\n   npm i\n   ```\n2. Next",
  ]) {
    const { bytes } = await makeWord("r.docx", markdown, async () => undefined);
    const numbers = strFromU8(unzipSync(bytes)["word/numbering.xml"] as Uint8Array);
    expect([...numbers.matchAll(/startOverride w:val="(\d+)"/g)].map(([, n]) => n)).toEqual([
      "1",
      "2",
    ]);
  }
  const { bytes } = await makeWord("r.docx", "- one\n\n  second\n- two", async () => undefined);
  expect(strFromU8(unzipSync(bytes)["word/document.xml"] as Uint8Array)).toMatch(
    /one<\/w:t><w:br\/><w:t[^>]*>second/,
  );
});
