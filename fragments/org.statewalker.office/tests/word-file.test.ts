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

/** `rewritten`: how the engine writes the unedited document from its model, if otherwise. */
function save(original: string, exported: string, edited: string, rewritten = exported) {
  const unedited = { exported: word(exported), rewritten: word(rewritten) };
  const { bytes, lost } = mergeWord(word(original), unedited, word(edited));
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
  const exported = word(p(run("One")), { "word/comments.xml": "<other/>" });
  const { bytes, lost } = mergeWord(
    word(original, { "word/comments.xml": "<c/>", "custom.xml": "<mine/>" }),
    { exported, rewritten: exported },
    exported,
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

test("a paragraph's properties the engine does not know stay, a section break among them", () => {
  const section = `<w:sectPr><w:pgSz w:orient="landscape"/></w:sectPr>`;
  const { saved, lost } = save(
    p(`<w:pPr><w:suppressAutoHyphens/>${section}</w:pPr>`, run("Text")) + p(run("Next")),
    p(`<w:pPr><w:suppressAutoHyphens/>${section}</w:pPr>`, run("Text")) + p(run("Next")),
    p(`<w:pPr><w:jc w:val="center"/></w:pPr>`, run("Text")) + p(run("Next")),
    p(run("Text")) + p(run("Next")),
  );
  expect(saved).toMatch(/<w:suppressAutoHyphens\/><w:jc w:val="center"\/><w:sectPr>/);
  expect(saved).toContain("landscape");
  expect(lost).toEqual({});
});

test("a section break is on the last paragraph its own is split into", () => {
  const { saved, paragraphs } = save(
    p(`<w:pPr><w:sectPr/></w:pPr>`, run("One")) + p(run("Next")),
    p(run("One")) + p(run("Next")),
    p(run("One")) + p(run("Two")) + p(run("Next")),
    p(run("One")) + p(run("Next")),
  );
  expect(paragraphs).toEqual(["One", "Two", "Next"]);
  expect(saved).toMatch(/One.*<w:sectPr\/>.*Two.*Next/);
  expect(saved.split("<w:sectPr")).toHaveLength(3);
});

test("a property the person takes away is gone", () => {
  const bold = p(run("Text", '<w:b/><w:lang w:val="fr"/>'));
  const { saved } = save(bold, bold, p(run("Text")), p(run("Text", "<w:b/>")));
  expect(saved).not.toContain("<w:b/>");
  expect(saved).toContain("<w:lang");
});

test("a page break stays one, and a symbol the engine writes as text is not doubled", () => {
  const symbol = `<w:r><w:sym w:font="Wingdings" w:char="F0FC"/></w:r>`;
  const original = p(run("A"), `<w:r><w:br w:type="page"/></w:r>`, run("B "), symbol, run(" C"));
  const engine = (start: string) => p(run(start), "<w:r><w:br/></w:r>", run("B \u2713 C"));
  const { saved, lost, paragraphs } = save(original, original, engine("QA"), engine("A"));
  expect(saved).toContain(`<w:br w:type="page"/>`);
  expect(saved).toContain("F0FC");
  expect(paragraphs).toEqual(["QAB  C"]);
  expect(lost).toEqual({});
});

test("a shape the engine leaves out stays, and an embedded object it draws stays one", () => {
  const shape = `<w:r><w:pict><rect/></w:pict></w:r>`;
  const object = `<w:r><w:object><ole/></w:object></w:r>`;
  const original = p(run("A"), shape, run("B"), object, run("C"));
  const engine = (start: string) =>
    p(run(start), run("B"), `<w:r><w:drawing><picture/></w:drawing></w:r>`, run("C"));
  const typed = save(original, original, engine("QA"), engine("A"));
  expect(typed.saved).toContain("<rect/>");
  expect(typed.saved).toContain("<ole/>");
  expect(typed.saved).not.toContain("<picture/>");
  expect(typed.lost).toEqual({});
  // the object taken out by the person
  const without = save(original, original, p(run("AB"), run("C")), engine("A"));
  expect(without.saved).not.toContain("<ole/>");
  expect(without.lost).toEqual({});
});

test("a picture keeps its crop and outline when its text is formatted or it is resized", () => {
  const picture = (size: number, image: string, inner: string) =>
    `<w:r><w:drawing xmlns:wp="wp" xmlns:a="a" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><wp:inline><wp:extent cx="${size}" cy="${size}"/><wp:docPr descr="Alt"/><a:blip r:embed="${image}"/>${inner}<a:spPr><a:ext cx="${size}" cy="${size}"/></a:spPr></wp:inline></w:drawing></w:r>`;
  const original = p(run("A"), picture(400000, "rId1", `<a:srcRect l="10"/>`));
  const edit = (size: number, image: string) =>
    save(original, original, p(run("A", "<w:b/>"), picture(size, image, "")));
  const bold = edit(400002, "rId1"); // the engine rounds
  expect(bold.saved).toContain("srcRect");
  expect(bold.saved).not.toContain("400002");
  const resized = edit(800000, "rId1");
  expect(resized.saved).toContain("srcRect");
  expect(resized.saved.match(/c[xy]="800000"/g)).toHaveLength(4);
  expect(resized.saved).not.toContain("400000");
  // another image in its place is not cropped as this one was
  expect(edit(400000, "rId2").saved).not.toContain("srcRect");
});

test("one emoji replaced by another that begins the same is whole", () => {
  const { paragraphs } = save(p(run("a \u{1F600}")), p(run("a \u{1F600}")), p(run("a \u{1F602}")));
  expect(paragraphs).toEqual(["a \u{1F602}"]);
});

test("a cell taken out beside one of the same text: a note that may be the wrong one is told", () => {
  const { saved, lost } = save(
    table(row(cell(p(run("Yes"), NOTE)), cell(p(run("Yes"))))),
    table(row(cell(p(run("Yes"))), cell(p(run("Yes"))))),
    table(row(cell(p(run("Yes"))))),
  );
  const alone = save(
    table(row(cell(p(run("Yes"), NOTE)), cell(p(run("No"))))),
    table(row(cell(p(run("Yes"))), cell(p(run("No"))))),
    table(row(cell(p(run("No"))))),
  );
  expect(alone.lost).toEqual({});
  expect(lost).toEqual(saved.includes("footnoteReference") ? {} : { note: 1 });
});

test("a long text edited at both ends keeps what is between them", () => {
  const words = (from: number) =>
    Array.from({ length: 400 }, (_, i) => `word${from + i} `).join("");
  const [one, two] = [words(0), words(400)];
  const { saved, lost, paragraphs } = save(
    p(run(one), NOTE, run(two)),
    p(run(one), run(two)),
    p(run(`Q1 ${one}`), run(`${two}Q2`)),
  );
  expect(paragraphs).toEqual([`Q1 ${one}${two}Q2`]);
  expect(saved).toContain(`word399 </w:t></w:r>${NOTE}`);
  expect(lost).toEqual({});
});

test("a document of thousands of paragraphs, the first and the last edited, keeps the others", () => {
  const all = (first: string, last: string, note = "") =>
    Array.from({ length: 2500 }, (_, i) =>
      p(run(i === 0 ? first : i === 2499 ? last : `Line ${i}`), i === 1000 ? note : ""),
    ).join("");
  const { saved, lost, paragraphs } = save(all("A", "Z", NOTE), all("A", "Z"), all("A1", "Z1"));
  expect(saved).toContain(`Line 1000</w:t></w:r>${NOTE}`);
  expect([paragraphs[0], paragraphs[2499], paragraphs.length]).toEqual(["A1", "Z1", 2500]);
  expect(lost).toEqual({});
});

test("what cannot be compared is told, and not taken for deleted", () => {
  // no part of it is there only once
  const text = (n: number) => "ab".repeat(n);
  const { lost } = save(
    p(run(text(1500)), NOTE, run("c"), run(text(1500))),
    p(run(text(1500)), run("c"), run(text(1500))),
    p(run(`x${"ba".repeat(3000)}y`)),
  );
  expect(lost).toEqual({ note: 1 });
});

test("of two text boxes the one whose line is formatted stays a text box", () => {
  const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const box = (text: string) =>
    `<w:r><w:drawing xmlns:wp="wp" xmlns:wps="wps"><wp:anchor><wp:extent cx="900000" cy="400000"/><wps:wsp>${text}</wps:wsp></wp:anchor></w:drawing></w:r>`;
  // the engine writes an image of it, numbered by how many it writes
  const image = (n: number, cx = 899996) =>
    `<w:r><w:drawing xmlns:wp="wp" xmlns:a="a" xmlns:r="${RELS}"><wp:anchor><wp:extent cx="${cx}" cy="400002"/><wp:docPr id="${n}" name="Picture ${n}"/><a:blip r:embed="rId${n}"/></wp:anchor></w:drawing></w:r>`;
  const file = (body: string, images: Record<string, string> = {}) =>
    word(body, {
      "word/_rels/document.xml.rels": `<Relationships>${Object.keys(images)
        .map((id) => `<Relationship Id="${id}" Target="media/${id}.svg"/>`)
        .join("")}</Relationships>`,
      ...Object.fromEntries(
        Object.entries(images).map(([id, svg]) => [`word/media/${id}.svg`, svg]),
      ),
    });
  const original = p(run("A"), box("ONE")) + p(run("B"), box("TWO"));
  const rewritten = file(p(run("A"), image(1)) + p(run("B"), image(2)), {
    rId1: "<one/>",
    rId2: "<two/>",
  });
  const edit = (last: string, images: Record<string, string>) => {
    const { bytes, lost } = mergeWord(
      file(original),
      { exported: file(original), rewritten },
      file(p(run("A"), box("ONE")) + p(run("B", "<w:b/>"), last), images),
    );
    return { saved: strFromU8(unzipSync(bytes)["word/document.xml"] as Uint8Array), lost };
  };
  const bold = edit(image(1), { rId1: "<two/>" });
  expect(bold.saved).toContain("TWO");
  expect(bold.saved).not.toContain("blip");
  expect(bold.saved).toContain(`cx="900000"`);
  expect(bold.lost).toEqual({});
  const wider = edit(image(1, 1800000), { rId1: "<two/>" });
  expect(wider.saved).toContain("TWO");
  expect(wider.saved).toContain(`cx="1800000"`);
  // a picture where it was: the box is gone, and a picture is no shape
  const other = edit(image(1), { rId1: "<other/>" });
  expect(other.saved).toContain("blip");
  expect(other.lost).toEqual({ shape: 1 });
});

test("a shape, an object or a cropped picture moved to another place is the same one there", () => {
  const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const drawing = (inner: string, embed = "") =>
    `<w:r><w:drawing xmlns:wp="wp" xmlns:wps="wps" xmlns:a="a" xmlns:r="${RELS}"><wp:inline><wp:extent cx="900000" cy="400000"/>${embed && `<a:blip r:embed="${embed}"/>`}${inner}</wp:inline></w:drawing></w:r>`;
  const file = (body: string) =>
    word(body, {
      "word/_rels/document.xml.rels": `<Relationships>${["shape", "object", "photo"]
        .map((name) => `<Relationship Id="${name}" Target="media/${name}.png"/>`)
        .join("")}</Relationships>`,
      ...Object.fromEntries(["shape", "object", "photo"].map((n) => [`word/media/${n}.png`, n])),
    });
  const originals = [
    drawing("<wps:wsp>TEXT</wps:wsp>"),
    `<w:r><w:object>OLE</w:object></w:r>`,
    drawing(`<a:srcRect l="20000"/>`, "photo"),
  ];
  const engines = ["shape", "object", "photo"].map((name) => drawing("", name));
  const read = (own: string) =>
    p(run("Start"), own) + table(row(cell(p(run("Cell"))))) + p(run("End"));
  for (const [i, marker] of ["wps:wsp", "w:object", "a:srcRect"].entries()) {
    const own = file(read(originals[i] as string));
    const merge = (edited: string) => {
      const unedited = { exported: own, rewritten: file(read(engines[i] as string)) };
      const { bytes, lost } = mergeWord(own, unedited, file(edited));
      return { lost, saved: strFromU8(unzipSync(bytes)["word/document.xml"] as Uint8Array) };
    };
    const engine = engines[i] as string;
    const start = p(run("Start"));
    for (const edited of [
      start + table(row(cell(p(run("Cell"))))) + p(run("End"), engine),
      start + table(row(cell(p(run("Cell"), engine)))) + p(run("End")),
      table(row(cell(p(run("Cell"))))) + p(run("End")) + p(engine),
    ]) {
      const { saved, lost } = merge(edited);
      expect(saved.split(`<${marker}`)).toHaveLength(2);
      expect(saved.indexOf(`<${marker}`)).toBeGreaterThan(saved.indexOf("Cell"));
      expect(lost).toEqual({});
    }
    // taken out, it is gone, and that is no loss
    const gone = merge(start + table(row(cell(p(run("Cell"))))) + p(run("End")));
    expect(gone.saved).not.toContain(marker);
    expect(gone.lost).toEqual({});
  }
});

test("a paragraph ended between a form field and a page break keeps the break", () => {
  const page = `<w:r><w:br w:type="page"/></w:r>`;
  const field = control("Mary", "<w:text/>");
  const read = p(run("Name "), field, page) + p(run("Last"));
  const anew = p(run("Name "), field, "<w:r><w:br/></w:r>") + p(run("Last"));
  const { saved, lost } = save(
    read,
    read,
    p(run("Name "), field) + p("<w:r><w:br/></w:r>") + p(run("Last")),
    anew,
  );
  expect(saved.match(/<w:br [^>]*page/g)).toHaveLength(1);
  expect(saved.match(/<w:br/g)).toHaveLength(1);
  expect(saved.indexOf("<w:br")).toBeGreaterThan(saved.indexOf("</w:p>"));
  expect(lost).toEqual({});
  // deleted, it is gone
  const gone = save(read, read, p(run("Name "), field) + p(run("Last")), anew);
  expect(gone.saved).not.toContain("<w:br");
  expect(gone.lost).toEqual({});
});

test("a footnote whose mark is still there stays when the text around it is deleted", () => {
  const mark = `<w:r><w:footnoteReference w:id="2"/></w:r>`;
  const block = (inner: string) =>
    `<w:sdt><w:sdtPr><w:id w:val="9"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
  const read = p(run("Start"), run("one"), mark, run("two"));
  const both = save(read, read, p(run("Start"), mark));
  expect(both.saved.match(/<w:footnoteReference/g)).toHaveLength(1);
  expect(both.lost).toEqual({});
  const own = p(run("Start"), block(run("one") + mark));
  const control = save(own, p(run("Start"), run("one"), mark), p(run("Start"), mark));
  expect(control.saved.match(/<w:footnoteReference/g)).toHaveLength(1);
  // deleted with the text, it goes
  const gone = save(read, read, p(run("Start")));
  expect(gone.saved).not.toContain("footnoteReference");
  expect(gone.lost).toEqual({});
});

test("a paragraph after a content control stays after it", () => {
  const block = (...inner: string[]) =>
    `<w:sdt><w:sdtPr><w:id w:val="9"/></w:sdtPr><w:sdtContent>${inner.join("")}</w:sdtContent></w:sdt>`;
  const { saved, lost } = save(
    block(p(run("Title")), p(run("Date"))) + p(run("Text")) + p(run("End")),
    p(run("Title")) + p(run("Date")) + p(run("Text")) + p(run("End")),
    ["Title", "Date", "Text", "End"].map((text) => p(`<w:pPr><w:jc/></w:pPr>`, run(text))).join(""),
  );
  const inside = /<w:sdtContent>.*<\/w:sdtContent>/.exec(saved)?.[0] ?? "";
  expect(
    inside
      .replace(/<[^>]*>/g, " ")
      .trim()
      .split(/ +/),
  ).toEqual(["Title", "Date"]);
  expect(saved.match(/<w:jc/g)).toHaveLength(4);
  expect(lost).toEqual({});
});

test("a paragraph begun before a form field that is filled in begins there", () => {
  const { saved, paragraphs } = save(
    p(run("Name: "), control("", "<w:text/>")),
    p(run("Name: "), control("", "<w:text/>")),
    p(run("Name: ")) + p(control("Mary", "<w:text/>")),
  );
  expect(paragraphs).toEqual(["Name: ", "Mary"]);
  expect(saved.match(/<w:sdt>/g)).toHaveLength(1);
});

const control = (text: string, props: string, id = 5) =>
  `<w:sdt><w:sdtPr><w:id w:val="${id}"/><w:tag w:val="T"/>${props}</w:sdtPr><w:sdtContent>${text && run(text)}</w:sdtContent></w:sdt>`;

test("a form field given another value stays one, with the value in it", () => {
  const props = `<w:lock w:val="sdtLocked"/><w:text/>`;
  const fill = (now: string, before = "Dear ", after = " end") =>
    save(
      p(run("Dear "), control("John", props), run(" end")),
      p(run("Dear "), control("John", "<w:text/>"), run(" end")),
      p(run(before), control(now, "<w:text/>"), run(after)),
    );
  for (const now of ["Mary", "Johnny", "Al John", "Jo", ""]) {
    const { saved, lost, paragraphs } = fill(now);
    expect(paragraphs).toEqual([`Dear ${now} end`]);
    const [, inside] = /<w:sdtContent>(.*)<\/w:sdtContent>/.exec(saved) ?? [];
    expect((inside ?? "").replace(/<[^>]*>/g, "")).toBe(now);
    expect(saved).toContain("sdtLocked");
    expect(lost).toEqual({});
  }
  // with what is around it
  const { saved, paragraphs } = fill("Mary", "Hello ", ", bye");
  expect(paragraphs).toEqual(["Hello Mary, bye"]);
  const [outside, inside] = [
    saved.replace(/<w:sdt>.*<\/w:sdt>/, "|"),
    /<w:sdtContent>.*<\/w:sdtContent>/.exec(saved)?.[0] ?? "",
  ].map((xml) => xml.replace(/<[^>]*>/g, "").trim());
  expect([outside, inside]).toEqual(["Hello |, bye", "Mary"]);
  // taken out by the person
  const without = save(
    p(run("Dear "), control("John", props)),
    p(run("Dear "), control("John", "<w:text/>")),
    p(run("Dear ")),
  );
  expect(without.saved).not.toContain("w:sdt>");
  expect(without.lost).toEqual({});
});

test("a form field's prompt goes with its first value, and a tick is a tick", () => {
  const prompt = save(
    p(control("Your name", "<w:showingPlcHdr/><w:text/>")),
    p(control("Your name", "<w:text/>")),
    p(control("Ron", "<w:text/>")),
  );
  expect(prompt.saved).not.toContain("showingPlcHdr");
  expect(prompt.paragraphs).toEqual(["Ron"]);
  const box = (on: number) =>
    `<w14:checkbox xmlns:w14="w14"><w14:checked w14:val="${on}"/></w14:checkbox>`;
  const ticked = save(
    p(control("\u2610", box(0))),
    p(control("\u2610", box(0))),
    p(control("\u2612", box(1))),
  );
  expect(ticked.saved).toContain(`w14:val="1"`);
  expect(ticked.paragraphs).toEqual(["\u2612"]);
});

test("a form field that shows the document's data is bound to it until it has another value", () => {
  const bound = `<w:dataBinding w:xpath="/c/n" w:storeItemID="{0}"/><w:text/>`;
  const fill = (first: string) =>
    save(
      p(control("John", bound), run("a")) + p(control("Zoo", bound, 6)),
      p(control("John", bound), run("a")) + p(control("Zoo", bound, 6)),
      p(control(first, "<w:text/>"), run("b")) + p(control("Zoo", bound, 6)),
    );
  const filled = fill("Mary");
  expect(filled.saved.match(/dataBinding/g)).toHaveLength(1);
  expect(filled.lost).toEqual({ binding: 1 });
  const other = fill("John");
  expect(other.saved.match(/dataBinding/g)).toHaveLength(2);
  expect(other.lost).toEqual({});
});

test("parts the engine adds or changes are written, those it never knew stay", () => {
  const exported = word(p(run("A")), { "word/styles.xml": "<engine/>" });
  const { bytes } = mergeWord(
    word(p(run("A")), { "word/styles.xml": "<old/>", "word/vbaProject.bin": "macro" }),
    { exported, rewritten: exported },
    word(p(run("A")), { "word/styles.xml": "<changed/>", "word/media/image1.png": "png" }),
  );
  const parts = unzipSync(bytes);
  expect(strFromU8(parts["word/styles.xml"] as Uint8Array)).toBe("<changed/>");
  expect(strFromU8(parts["word/vbaProject.bin"] as Uint8Array)).toBe("macro");
  expect(strFromU8(parts["word/media/image1.png"] as Uint8Array)).toBe("png");
});
