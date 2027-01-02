// Word and PowerPoint files taken apart and written again: what the model is given, which words keep
// which look, and that all else in the file keeps its bytes.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { expect, test } from "vitest";
import type { Piece } from "../src/marks.js";
import { officePieces } from "../src/office.js";
import { loud } from "./model.js";

const r = (text: string, look = "") =>
  `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (inner: string, look = "") =>
  `<w:p w:rsidR="00AB">${look && `<w:pPr>${look}</w:pPr>`}${inner}</w:p>`;
const run = (inner: string) => `<w:r>${inner}</w:r>`;
const ends = (type: string) => run(`<w:fldChar w:fldCharType="${type}"/>`);
const field = (code: string, shown: string) =>
  `${ends("begin")}${run(`<w:instrText> ${code} </w:instrText>`)}${ends("separate")}${shown}${ends("end")}`;
const wordPart = (body: string) => `<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`;
const zip = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])));
const STYLES =
  '<w:styles><w:rPrDefault><w:lang w:val="en-US" w:eastAsia="ja-JP"/></w:rPrDefault></w:styles>';
const docx = (body: string, more: Record<string, string> = {}) =>
  zip({
    "[Content_Types].xml": "<Types/>",
    "word/document.xml": wordPart(body),
    "word/styles.xml": STYLES,
    "customXml/item1.xml": "<kept/>",
    ...more,
  });
const slide = (...shapes: string[]) => `<p:sld><p:spTree>${shapes.join("")}</p:spTree></p:sld>`;
const shape = (type: string, inner: string) =>
  `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${inner}</p:txBody></p:sp>`;
const pptx = (parts: Record<string, string>) =>
  zip({ "[Content_Types].xml": "<Types/>", "ppt/presentation.xml": "<p:presentation/>", ...parts });

const texts = (name: string, bytes: Uint8Array) =>
  officePieces(name, bytes).pieces.map((p) => p.text);
/** What the model is given. */
const given = (pieces: readonly Piece[]) => pieces.map(({ is: _, ...its }) => its);
const partsOf = (bytes: Uint8Array) =>
  Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));
/** The body of a Word document whose pieces are answered by `says`. */
function body(inner: string, says: (text: string) => string | undefined = loud) {
  const taken = officePieces("a.docx", docx(inner));
  const made = partsOf(taken.write(taken.pieces.map((p) => says(p.text))) as Uint8Array);
  return made["word/document.xml"]?.slice(wordPart("").length - 22, -22);
}

const BOLD = "<w:b/>";
const LINK = '<w:hyperlink r:id="rId5" w:history="1">';
const PICTURE = run('<w:drawing><a:blip r:embed="rId9"/></w:drawing>');

test("the words of a paragraph keep their look, and what is no words stays in its place", () => {
  const its = p(
    `${r("The price ", '<w:lang w:val="en-GB"/>')}<w:proofErr w:type="spellStart"/>${r("is ")}${r("firm ", BOLD)}${r("until", BOLD)}${r(" March.")}${run("<w:tab/>")}${LINK}${r("Our terms", "<w:u/>")}</w:hyperlink>${r(" hold")}${PICTURE}`,
    '<w:jc w:val="both"/>',
  );
  expect(given(officePieces("a.docx", docx(its)).pieces)).toEqual([
    {
      text: "The price is <1>firm until</1> March.<2/><3>Our terms</3> hold",
      soft: [1],
    },
  ]);
  expect(body(its, () => "<3>Unsere AGB</3> gelten.<2/>Der Preis ist <1>fest</1> & gut")).toBe(
    p(
      `${LINK}${r("Unsere AGB", "<w:u/>")}</w:hyperlink>${r(" gelten.")}${run("<w:tab/>")}${r("Der Preis ist ")}${r("fest", BOLD)}${r(" &amp; gut")}${PICTURE}`,
      '<w:jc w:val="both"/>',
    ),
  );
});

test("a paragraph without a translation, and all other parts, keep their bytes", () => {
  const its =
    p(r("One", '<w:lang w:val="en-GB"/>') + r(" more")) + p(r("Two")) + p(r("12,5")) + p("");
  expect(body(its, () => undefined)).toBe(its);
  expect(body(its, (text) => (text === "Two" ? "Zwei" : undefined))).toBe(
    its.replace("Two", "Zwei"),
  );
  const before = docx(its, { "word/media/image1.png": "\u0089PNG" });
  const taken = officePieces("a.docx", before, "de");
  const made = partsOf(taken.write(["Eins mehr", "Zwei"]) as Uint8Array);
  expect(Object.keys(made)).toEqual(Object.keys(partsOf(before)));
  const changed = Object.keys(made).filter((name) => made[name] !== partsOf(before)[name]);
  expect(changed.sort()).toEqual(["word/document.xml", "word/styles.xml"]);
  // the speller reads it as German now
  expect(made["word/styles.xml"]).toBe(STYLES.replace("en-US", "de-DE"));
});

test("headers, notes, tables and text boxes are translated, under their heading", () => {
  const box = (words: string) => `<w:txbxContent>${p(r(words))}</w:txbxContent>`;
  const anchored = run(
    `<mc:AlternateContent><mc:Choice>${box("In a box")}</mc:Choice><mc:Fallback>${box("In a box")}</mc:Fallback></mc:AlternateContent>`,
  );
  const its = `${p(r("Scope"), '<w:pStyle w:val="Heading1"/>')}<w:tbl><w:tr><w:tc>${p(r("Slates"))}</w:tc></w:tr></w:tbl>${p(r("See ") + anchored + r("here"))}`;
  const taken = officePieces(
    "a.docx",
    docx(its, {
      "word/header1.xml": `<w:hdr>${p(r("The offer"))}</w:hdr>`,
      "word/footnotes.xml": `<w:footnotes>${p(`${run("<w:footnoteRef/>")}${r(" A note")}`)}</w:footnotes>`,
      "word/comments.xml": `<w:comments>${p(r("Nobody else reads this"))}</w:comments>`,
    }),
  );
  const under = "Scope";
  expect(given(taken.pieces).slice(0, 5)).toEqual([
    { text: "Scope" },
    { text: "Slates", under },
    { text: "In a box", under },
    { text: "In a box", under },
    { text: "See <1/>here", under },
  ]);
  expect(
    taken.pieces
      .slice(5)
      .map((piece) => piece.text)
      .sort(),
  ).toEqual(["A note", "The offer"]);
  const made = partsOf(taken.write(taken.pieces.map((p) => loud(p.text))) as Uint8Array);
  expect(made["word/document.xml"]).toBe(
    wordPart(
      its
        .replace("Scope", "SCOPE")
        .replace("Slates", "SLATES")
        .replaceAll("In a box", "IN A BOX")
        .replace("See ", "SEE ")
        .replace("here", "HERE"),
    ),
  );
  expect(made["word/footnotes.xml"]).toContain(`${run("<w:footnoteRef/>")}${r(" A NOTE")}`);
  // the box is translated, though what it stands in is not
  const box2 = taken.write(taken.pieces.map((p) => (p.text === "In a box" ? "Box" : undefined)));
  expect(partsOf(box2 as Uint8Array)["word/document.xml"]).toBe(
    wordPart(its.replaceAll("In a box", "Box")),
  );
});

test("a field that Word works out stays whole; the words of a typed link are translated", () => {
  const page = field("PAGE", r("3"));
  const link = field('HYPERLINK "https://example.org/"', r("our site"));
  const its = p(r("Page ") + page + r(" of ") + link);
  expect(texts("a.docx", docx(its))).toEqual(["Page <1/> of <2>our site</2>"]);
  expect(body(its)).toBe(p(r("PAGE ") + page + r(" OF ") + link.replace("our site", "OUR SITE")));
  // a contents list begins in one paragraph and ends in another
  const first = p(
    `${ends("begin")}${run("<w:instrText>TOC</w:instrText>")}${ends("separate")}${r("Scope")}${run("<w:tab/>")}${field("PAGEREF a", r("2"))}`,
  );
  const whole = first + p(ends("end"));
  expect(texts("a.docx", docx(whole))).toEqual(["Scope"]);
  expect(body(whole)).toBe(whole.replace("Scope", "SCOPE"));
});

test("tracked changes stay: what was deleted isn't translated, and it is told", () => {
  const del = '<w:del w:id="1"><w:r><w:delText>may</w:delText></w:r></w:del>';
  const its = p(`${r("We ")}${del}<w:ins w:id="2">${r("will")}</w:ins>${r(" start")}`);
  const taken = officePieces("a.docx", docx(its));
  expect(taken.tracked).toBe(true);
  expect(taken.pieces.map((p) => p.text)).toEqual(["We <1/><2>will</2> start"]);
  expect(body(its)).toBe(p(`${r("WE ")}${del}<w:ins w:id="2">${r("WILL")}</w:ins>${r(" START")}`));
  expect(officePieces("a.docx", docx(p(r("Plain")))).tracked).toBe(false);
});

test("what is filled in from elsewhere stays, a form's own words are translated", () => {
  const control = (more: string, words: string) =>
    `<w:sdt><w:sdtPr>${more}</w:sdtPr><w:sdtContent>${r(words)}</w:sdtContent></w:sdt>`;
  const its = p(
    `${r("For ")}${control("<w:dataBinding/>", "ACME")}${r(" by ")}${control("", "the team")}${r(" in ")}${control('<w:lock w:val="contentLocked"/>', "May")}${r(" or so")}`,
  );
  expect(texts("a.docx", docx(its))).toEqual(["For <1/> by <2>the team</2> in <3/> or so"]);
  expect(body(its)).toContain(control("", "THE TEAM"));
});

test("words that look like a mark or like XML are words", () => {
  const its = p(r("Use &lt;1&gt; &amp; &lt;b&gt;"));
  expect(texts("a.docx", docx(its))).toEqual(["Use &lt;1> & <b>"]);
  expect(body(its, (text) => text)).toBe(p(r("Use &lt;1&gt; &amp; &lt;b&gt;")));
  expect(body(its, () => "a\u0001</w:t>\nb")).toBe(p(r("a&lt;/w:t&gt; b")));
});

test("slides, their notes and tables, in the order of the slides", () => {
  const a = (text: string, look = '<a:rPr lang="en-US" dirty="0"/>') =>
    `<a:r>${look}<a:t>${text}</a:t></a:r>`;
  const bold = '<a:rPr lang="en-US" b="1"/>';
  const link = '<a:rPr lang="en-US"><a:hlinkClick r:id="rId2"/></a:rPr>';
  const last = '<a:endParaRPr lang="en-US"/>';
  const words = `<a:p><a:pPr lvl="1"/>${a("The street ")}${a("stays ", '<a:rPr lang="en-GB"/>')}${a("open", bold)}<a:br/>${a("see our long page", link)}${last}</a:p>`;
  const bytes = pptx({
    "ppt/slides/slide10.xml": slide(shape("title", `<a:p>${a("Ten")}</a:p>`)),
    "ppt/slides/slide2.xml": slide(
      shape("ctrTitle", `<a:p>${a("Works")}</a:p>`),
      shape("body", words),
      `<a:tbl><a:tc><a:txBody><a:p>${a("Slates")}</a:p></a:txBody></a:tc></a:tbl>`,
    ),
    "ppt/notesSlides/notesSlide2.xml": slide(
      shape("body", `<a:p>${a("Say hello")}</a:p>`),
      shape("sldNum", `<a:p><a:fld type="slidenum"><a:t>2</a:t></a:fld></a:p>`),
    ),
    "ppt/slideMasters/slideMaster1.xml": slide(shape("title", `<a:p>${a("Click here")}</a:p>`)),
  });
  const taken = officePieces("a.pptx", bytes, "pt-BR");
  expect(given(taken.pieces)).toEqual([
    { text: "Works" },
    { text: "The street stays <1>open</1><2/><3>see our long page</3>", soft: [1], under: "Works" },
    { text: "Slates", under: "Works" },
    { text: "Say hello" },
    { text: "Ten" },
  ]);
  const made = partsOf(taken.write(taken.pieces.map((p) => loud(p.text))) as Uint8Array);
  const pt = (look: string) => look.replace(/ lang="[^"]*"(?: dirty="0")?/, ' lang="pt-BR"');
  expect(made["ppt/slides/slide2.xml"]).toContain(
    `<a:p><a:pPr lvl="1"/>${a("THE STREET STAYS ", '<a:rPr lang="pt-BR"/>')}${a("OPEN", pt(bold))}<a:br/>${a("SEE OUR LONG PAGE", pt(link))}${last}</a:p>`,
  );
  expect(made["ppt/notesSlides/notesSlide2.xml"]).toContain('<a:fld type="slidenum"><a:t>2</a:t>');
  expect(made["ppt/slideMasters/slideMaster1.xml"]).toContain("Click here");
});

test("a signed file says so, a damaged one and no Office file are refused", () => {
  const signed = docx(p(r("Yes")), {
    "_xmlsignatures/origin.sigs": "",
    "_xmlsignatures/sig1.xml": "<Signature/>",
  });
  expect(officePieces("a.docx", signed).signed).toBe(true);
  for (const bytes of [new Uint8Array(0), strToU8("words"), docx("").slice(0, 200), pptx({})])
    expect(() => officePieces("a.docx", bytes)).toThrow();
  expect(() =>
    officePieces("a.docx", zip({ "word/document.xml": "<w:p>".repeat(100_000) })),
  ).toThrow();
});

test("crafted paragraphs are read and written in time", { timeout: 20_000 }, () => {
  const inner = `<w:txbxContent>${p(r("a"))}</w:txbxContent>`;
  for (const its of [
    p((run("<w:tab/>") + r("a") + r("b", BOLD)).repeat(20_000)),
    p(run(inner).repeat(20_000) + r("word")),
    p(ends("begin").repeat(20_000) + r("word") + ends("end").repeat(20_000)),
    p(ends("separate").repeat(20_000) + r("word")),
  ]) {
    const taken = officePieces("a.docx", docx(its));
    taken.write(taken.pieces.map((piece) => piece.text));
  }
});

test("paragraphs that are bound or locked as a whole stay, and a tag keeps what it says of itself", () => {
  const block = (properties: string, text: string) =>
    `<w:sdt><w:sdtPr>${properties}</w:sdtPr><w:sdtContent>${p(r(text))}</w:sdtContent></w:sdt>`;
  const its =
    block('<w:dataBinding w:xpath="/a"/>', "Bound") +
    block('<w:lock w:val="sdtContentLocked"/>', "Locked") +
    block('<w:alias w:val="Name"/>', "Free");
  expect(texts("a.docx", docx(its))).toEqual(["Free"]);
  expect(body(its)).toBe(its.replace("Free", "FREE"));
  const own = '<w:smartTagPr><w:attr w:name="a" w:val="b"/></w:smartTagPr>';
  const tagged = p(`${r("In ")}<w:smartTag w:element="City">${own}${r("Oslo", BOLD)}</w:smartTag>`);
  expect(body(tagged)).toBe(tagged.replace("In ", "IN ").replace("Oslo", "OSLO"));
});

test("a file saved by another editor is the same but for its words, and another look is not", () => {
  const all = (xml: string) => {
    const { pieces, steady } = officePieces("a.docx", docx(xml));
    return steady?.(pieces.map(() => "x"));
  };
  const one = all(`${p(r("One", "<w:b w:val='1' />"))}<w:sectPr></w:sectPr>`);
  expect(all(`${p(r("Eins", '<w:b w:val="1"/>'))}<w:sectPr/>`)).toBe(one);
  expect(all(`${p(r("One", '<w:b w:val="0"/>'))}<w:sectPr/>`)).not.toBe(one);
  const declared = (head: string) => {
    const file = zip({ "word/document.xml": head + wordPart(p(r("One"))) });
    return officePieces("a.docx", file).steady?.(["x"]);
  };
  expect(declared("<?xml version='1.0' encoding='UTF-8'?>\n")).toBe(declared(""));
});
