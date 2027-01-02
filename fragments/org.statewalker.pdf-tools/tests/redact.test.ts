// Words and areas blacked out, by the command and the Worker it loads: what was under the boxes is
// looked for in all that the new file holds.

import {
  decodePDFRawStream,
  degrees,
  PDFDocument,
  type PDFPage,
  PDFRawStream,
  PDFString,
  rgb,
} from "@cantoo/pdf-lib";
import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView } from "@statewalker/system.workbench/api";
import { decode, encode } from "fast-png";
import { beforeAll, expect, test } from "vitest";
import { AT, application, withPdfium } from "./application.js";
import { bookmarks, hex, inside, name, pdf, seen, textsOf } from "./pdfs.js";

const SECRET = "Zephyrine";
let shipped = "";
beforeAll(async () => {
  shipped = `${await withPdfium()}/shipped`;
});

/** Nothing of the secret is there: in the text, in any stream or string, however it is written. */
async function expectGone(bytes: Uint8Array, secret = SECRET) {
  const utf16 = Buffer.from(secret, "utf16le").swap16();
  const all = `${await inside(bytes)}${Buffer.from(bytes).toString("latin1")}`;
  for (const its of [secret, hex(secret), utf16.toString("latin1")])
    expect(all.toLowerCase()).not.toContain(its.toLowerCase());
  expect(all.toUpperCase()).not.toContain(utf16.toString("hex").toUpperCase());
  expect((await textsOf(bytes)).join()).not.toMatch(new RegExp(secret, "i"));
}
const draw = (page: PDFPage | undefined, text: string, y: number) =>
  page?.drawText(text, { x: 20, y, size: 14 });

/** A PDF that says the secret wherever one can. */
const telling = () =>
  pdf("Page", 2, async (d, [one, two]) => {
    const { context } = d;
    d.setTitle(`Letter of ${SECRET}`);
    d.setKeywords([SECRET, "other"]);
    const xmp = context.stream(`<x:xmpmeta xmlns:x="adobe:ns:meta/">${SECRET}</x:xmpmeta>`, {
      Type: "Metadata",
      Subtype: "XML",
    });
    d.catalog.set(name("Metadata"), context.register(xmp));
    bookmarks(d, [
      [`About ${SECRET}`, two as PDFPage],
      ["Other", one as PDFPage],
    ]);
    await d.attach(Buffer.from(`${SECRET} again`), `${SECRET}.txt`);
    draw(one, `Dear ${SECRET}, good day`, 300);
    draw(one, `${SECRET.toUpperCase()}S`, 280);
    // what a screen reader is to read for it, and a drawing that is never drawn
    const aside = `/Span <</ActualText (${SECRET})>> BDC EMC`;
    one?.node.addContentStream(context.register(context.stream(aside)));
    const unused = context.stream(`BT (${SECRET}) Tj ET`, { Type: "XObject", Subtype: "Form" });
    one?.node.setXObject(name("Unused"), context.register(unused));
    const note = (Subtype: string, more = {}) =>
      context.register(
        context.obj({
          Type: "Annot",
          Subtype,
          Rect: [200, 0, 220, 20],
          Contents: PDFString.of(SECRET),
          ...more,
        }),
      );
    one?.node.addAnnot(note("Text"));
    const action = { S: "URI", URI: PDFString.of(`https://a.example/${SECRET}`) };
    one?.node.addAnnot(note("Link", { A: action }));
    const plain = { S: "URI", URI: PDFString.of("https://b.example/") };
    const { Contents: _, ...rest } = { Contents: 0, A: plain };
    two?.node.addAnnot(
      context.register(
        context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 20, 20], ...rest }),
      ),
    );
    const field = d.getForm().createTextField("who");
    field.setText(`${SECRET} Ltd`);
    if (two) field.addToPage(two, { x: 20, y: 100, width: 200, height: 20 });
  });

test("a word is taken out of everything a PDF says, and the rest stays", async () => {
  const { run, write, read, names } = await application({ shipped });
  const before = await telling();
  await expect(expectGone(before)).rejects.toThrow();
  await write("secret.pdf", before);
  const made = await run.redactPdf({
    file: `${AT}/secret.pdf`,
    words: [SECRET.toLowerCase(), "nobody"],
  });
  expect(made).toMatchObject({
    uri: `${AT}/secret, blacked out.pdf`,
    pages: 2,
    found: 3,
    missing: ["nobody"],
  });
  const bytes = await read(made.uri as string);
  await expectGone(bytes);
  const its = await seen(bytes);
  expect(its.title).toBe("Letter of █████");
  expect(its.outline).toEqual([
    ["About █████", 2],
    ["Other", 1],
  ]);
  const [one, two] = its.pages;
  expect(one?.text).toMatch(/Page 1.*Dear.*good day/);
  // a field is a part of the page now; a link elsewhere stays
  expect(two?.text).toMatch(/Page 2.*Ltd/);
  expect([two?.fields, two?.links.length, one?.links.length]).toEqual([[], 1, 0]);
  expect(await read(`${AT}/secret.pdf`)).toEqual(before);
  // where the words are, and only some of them
  const { matches = [] } = await run.redactPdf({
    file: `${AT}/secret.pdf`,
    words: [SECRET],
    look: true,
  });
  expect(matches.map(({ number, page, word }) => [number, page, word])).toEqual([
    [1, 1, SECRET],
    [2, 1, SECRET],
    [3, 2, SECRET],
  ]);
  expect(matches[0]?.text).toContain(`Dear ${SECRET}, good day`);
  const some = await run.redactPdf({ file: `${AT}/secret.pdf`, words: [SECRET], matches: [2, 3] });
  const left = (await textsOf(await read(some.uri as string))).join();
  expect(left.match(new RegExp(SECRET, "gi"))).toEqual([SECRET]);
  // nothing is made of what can't be done
  const all = await names();
  const file = `${AT}/secret.pdf`;
  for (const [input, why] of [
    [{}, "Say which words"],
    [{ words: ["nobody"] }, "Nothing of it was found in secret.pdf"],
    [{ words: [SECRET], matches: [9] }, "Nothing of it was found"],
    [{ areas: [{ page: 3, left: 0, top: 0, width: 9, height: 9 }] }, "There is no page 3"],
  ] as const)
    await expect(run.redactPdf({ file, ...(input as object) })).rejects.toThrow(why);
  expect(await names()).toEqual(all);
}, 60_000);

test("an area is taken out of a scan's own pixels, of drawings and of text, as the page is shown", async () => {
  const { run, write, read } = await application({ shipped });
  const [width, height] = [300, 400];
  const data = new Uint8Array(width * height * 3).map((_, i) => (i % 3 === 0 ? 250 : 40));
  const scan = encode({ width, height, data, channels: 3 });
  const bytes = await pdf("Under", 2, async (d, [one, two]) => {
    const image = await d.embedPng(scan);
    one?.drawImage(image, { x: 0, y: 0, width, height });
    // a page on its side: its shown upper left corner is its lower left one
    two?.setRotation(degrees(90));
    two?.drawText("CORNER", { x: 5, y: 5, size: 12 });
    // a handwriting, within the area
    two?.drawSvgPath("M 0 0 C 10 10 20 0 30 10 C 20 20 10 10 5 20", {
      x: 40,
      y: 40,
      borderColor: rgb(0, 0, 1),
    });
  });
  await write("scan.pdf", bytes);
  const made = await run.redactPdf({
    file: `${AT}/scan.pdf`,
    areas: [
      { page: 1, left: 30, top: 40, width: 100, height: 50 },
      { page: 2, left: 0, top: 0, width: 90, height: 90 },
    ],
  });
  expect(made.pictures).toBeUndefined();
  const its = await read(made.uri as string);
  const document = await PDFDocument.load(its);
  const streams = document.context
    .enumerateIndirectObjects()
    .flatMap(([, o]) => (o instanceof PDFRawStream ? [o] : []));
  const image = streams.find((o) => o.dict.get(name("Subtype")) === name("Image"));
  const pixels = decodePDFRawStream(image as PDFRawStream).decode();
  const at = (x: number, y: number) => [...pixels.slice((y * width + x) * 3).slice(0, 3)];
  expect([at(31, 41), at(128, 88)]).toEqual([
    [0, 0, 0],
    [0, 0, 0],
  ]);
  expect([at(25, 41), at(80, 95)]).toEqual([
    [250, 40, 40],
    [250, 40, 40],
  ]);
  const [, two] = await textsOf(its);
  expect(two).toBe("Under 2");
  const drawings = streams.map(
    (o) => o.dict.has(name("Subtype")) || decodePDFRawStream(o).decode(),
  );
  const curves = drawings.filter(
    (d) => d !== true && / c\n/.test(Buffer.from(d).toString("latin1")),
  );
  expect(curves).toEqual([]);
}, 60_000);

test("a page that can't be cut for sure becomes a picture of itself, black boxes in it", async () => {
  const { run, write, read } = await application({ shipped });
  const bytes = await pdf("Kept", 2, (_, [page]) => {
    draw(page, SECRET, 300);
    // a handwriting that goes through the word and on
    page?.drawSvgPath("M 0 0 C 50 40 100 -40 200 10", {
      x: 10,
      y: 305,
      borderColor: rgb(1, 0, 0),
    });
  });
  await write("a.pdf", bytes);
  const made = await run.redactPdf({ file: `${AT}/a.pdf`, words: [SECRET] });
  expect(made).toMatchObject({ pictures: "1", found: 1 });
  const its = await read(made.uri as string);
  await expectGone(its);
  expect(await textsOf(its)).toEqual(["", "Kept 2"]);
  // scanned as it were: its words are not seen, and it is said so
  const again = await run.redactPdf({ file: made.uri as string, words: ["kept"] });
  expect(again).toMatchObject({ unread: "1", found: 1 });
  const drawn = await run.pagesToPictures({ file: made.uri as string, pages: "1", dots: 72 });
  const picture = decode(await read(drawn.files?.[0] as string));
  const dot = (x: number, y: number) => [
    ...picture.data.slice((y * picture.width + x) * 3).slice(0, 3),
  ];
  expect(Math.max(...dot(50, 95))).toBeLessThan(20);
  expect(Math.min(...dot(250, 20))).toBeGreaterThan(240);
}, 60_000);

test("pages that may still show a word are named: a stamped scan, letters a font doesn't name", async () => {
  const { run, write, read } = await application({ shipped });
  const scan = encode({ width: 6, height: 8, channels: 3, data: new Uint8Array(144).fill(200) });
  const bytes = await pdf("Page", 4, async (document, [one, two, three, four]) => {
    draw(one, SECRET, 300);
    const picture = await document.embedPng(scan);
    const { width = 0, height = 0 } = two?.getSize() ?? {};
    two?.drawImage(picture, { x: 0, y: 0, width, height });
    draw(two, "ACME-000002", 20);
    // a logo is no scan
    three?.drawImage(picture, { x: 10, y: 10, width: 30, height: 20 });
    const { context } = document;
    const Differences = [65, "g12", "g13", "g14"];
    const font = {
      ...{ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", FirstChar: 65, LastChar: 67 },
      ...{ Widths: [600, 600, 600], Encoding: { Type: "Encoding", Differences } },
    };
    four?.node.setFontDictionary(name("G"), context.register(context.obj(font as never)));
    four?.node.addContentStream(
      context.register(context.stream("BT /G 12 Tf 20 100 Td (ABC) Tj ET")),
    );
  });
  await write("a.pdf", bytes);
  const made = await run.redactPdf({ file: `${AT}/a.pdf`, words: [SECRET] });
  expect(made).toMatchObject({ found: 1, unread: "2, 4" });
  await expectGone(await read(made.uri as string));
}, 60_000);

test("patterns, masks and shapes that cut others out don't keep what was black", async () => {
  const { run, write, read } = await application({ shipped });
  const bytes = await pdf("Page", 4, ({ context }, pages) => {
    const stream = (text: string, more: Record<string, unknown>) =>
      context.register(context.stream(text, more as never));
    const drawn = (i: number, text: string, more: Record<string, unknown> = {}) => {
      const node = pages[i]?.node;
      for (const [kind, its] of Object.entries(more))
        node?.Resources()?.set(name(kind), context.obj(its as never));
      node?.addContentStream(context.register(context.stream(text)));
    };
    const font = context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" });
    const Resources = { Font: { H: font } };
    const says = `BT /H 20 Tf 30 90 Td (${SECRET}) ' ET`;
    const Pattern = {
      P: stream(says, {
        ...{ Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1, Resources },
        ...{ BBox: [0, 0, 300, 180], XStep: 300, YStep: 180 },
      }),
    };
    drawn(0, "/Pattern cs /P scn 0 0 300 180 re f", { Pattern });
    const G = stream(`1 g ${says}`, {
      ...{ Type: "XObject", Subtype: "Form", BBox: [0, 0, 300, 180], Resources },
      Group: { S: "Transparency", CS: "DeviceGray" },
    });
    const ExtGState = { S: { Type: "ExtGState", SMask: { S: "Luminosity", G } } };
    drawn(1, "q /S gs 0 0 300 180 re f Q", { ExtGState });
    // a handwriting
    const hand = "30 90 m 50 99.125 60 80 70 110 c 80 130 90 80 110 100 c 100 85 l 40 85 l h";
    drawn(2, `q ${hand} W n 0 0 300 180 re f Q`);
    drawn(3, "q 20 80 100 40 re W n 0 0 300 180 re f Q");
  });
  await write("a.pdf", bytes);
  const areas = [1, 2, 3, 4].map((page) => ({ page, left: 20, top: 280, width: 120, height: 45 }));
  const made = await run.redactPdf({ file: `${AT}/a.pdf`, areas });
  expect(made).toMatchObject({ pictures: "1-3", unread: "1-2" });
  const its = await read(made.uri as string);
  await expectGone(its);
  expect(await inside(its)).not.toContain("99.125");
  expect(await textsOf(its)).toEqual(["", "", "", "Page 4"]);
  // where only words are looked for, it is said that these pages have some that can't be read
  const look = await run.redactPdf({ file: `${AT}/a.pdf`, words: [SECRET], look: true });
  expect(look).toMatchObject({ found: 0, unread: "1-2" });
}, 60_000);

test("what a picture says of itself, and an address, are gone; what holds in one is a picture", async () => {
  const { run, write, read } = await application({ shipped });
  const [width, height] = [400, 400];
  const bytes = await pdf("Page", 2, (d, [one, two]) => {
    const { context } = d;
    const picture = (data: Uint8Array, more: Record<string, unknown>) =>
      context.register(
        context.stream(data, {
          ...{ Type: "XObject", Subtype: "Image", BitsPerComponent: 8, ...more },
        } as never),
      );
    const say = { Type: "Metadata", Subtype: "XML" };
    const Metadata = context.register(context.stream(`<x:xmpmeta>${SECRET}</x:xmpmeta>`, say));
    const small = { Width: 10, Height: 10, ColorSpace: "DeviceRGB" };
    const other = picture(Buffer.from(SECRET.repeat(40).slice(0, 300)), small);
    const Alternates = [{ Image: other, DefaultForPrinting: true }];
    const mine = picture(new Uint8Array(300).fill(90), { ...small, Metadata, Alternates });
    one?.node.setXObject(name("I"), mine);
    one?.node.addContentStream(context.register(context.stream("q 50 0 0 50 10 10 cm /I Do Q")));
    draw(one, SECRET, 300);
    const uri = `https://a.example/?q=${SECRET[0]}%65${SECRET.slice(2)}`;
    const A = { S: "URI", URI: PDFString.of(uri) };
    one?.node.addAnnot(
      context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [200, 0, 220, 20], A })),
    );
    // scanned text as a mask over one colour: PDFium writes it otherwise than it had it
    const holes = new Uint8Array((width * height) / 8).fill(255);
    for (const top of [100, 300])
      for (let y = top; y < top + 30; y++)
        for (let x = 5; x < 45; x++) if (x % 3) holes[(y * width) / 8 + x] = 0;
    const size = { Width: width, Height: height };
    const Mask = picture(holes, { ...size, ImageMask: true, BitsPerComponent: 1 });
    const ink = new Uint8Array(width * height * 3).fill(20);
    two?.node.setXObject(name("I"), picture(ink, { ...size, ColorSpace: "DeviceRGB", Mask }));
    two?.node.addContentStream(context.register(context.stream("q 280 0 0 280 10 60 cm /I Do Q")));
  });
  await write("a.pdf", bytes);
  const areas = [{ page: 2, left: 40, top: 120, width: 60, height: 40 }];
  const made = await run.redactPdf({ file: `${AT}/a.pdf`, words: [SECRET], areas });
  expect(made).toMatchObject({ found: 1, pictures: "2" });
  const its = await read(made.uri as string);
  await expectGone(its);
  expect(await inside(its)).not.toContain(`${SECRET[0]}%65`);
}, 60_000);

test("notes no program gave a look are read and kept; what is no drawing makes no page a picture", async () => {
  const { run, write, read } = await application({ shipped });
  const bytes = await pdf("Page", 2, ({ context }, [one, two]) => {
    draw(one, SECRET, 300);
    const note = (more: Record<string, unknown>) =>
      one?.node.addAnnot(context.register(context.obj({ Type: "Annot", F: 4, ...more } as never)));
    note({
      ...{ Subtype: "FreeText", Rect: [20, 100, 250, 130] },
      ...{ Contents: PDFString.of(`Note ${SECRET}`), DA: PDFString.of("/Helv 12 Tf 0 g") },
    });
    // over "Page 1"
    const QuadPoints = [20, 220, 90, 220, 20, 195, 90, 195];
    note({ Subtype: "Highlight", Rect: [20, 195, 90, 220], QuadPoints, C: [1, 1, 0] });
    // a table of numbers, one of them that of "("
    const table = context.register(context.stream(Uint8Array.of(0, 0x28, 0, 1)));
    const DescendantFonts = [
      { Type: "Font", Subtype: "CIDFontType2", BaseFont: "A", CIDToGIDMap: table },
    ];
    const font = { Type: "Font", Subtype: "Type0", BaseFont: "A", DescendantFonts };
    two?.node.setFontDictionary(name("A"), context.register(context.obj(font as never)));
  });
  await write("a.pdf", bytes);
  const made = await run.redactPdf({ file: `${AT}/a.pdf`, words: [SECRET] });
  expect(made.found).toBe(2);
  expect(made.pictures ?? "").not.toContain("2");
  const its = await read(made.uri as string);
  await expectGone(its);
  expect((await textsOf(its))[1]).toBe("Page 2");
  const drawn = await run.pagesToPictures({ file: made.uri as string, pages: "1", dots: 72 });
  const { data, width } = decode(await read(drawn.files?.[0] as string));
  const dot = (x: number, y: number) => [...data.slice((y * width + x) * 3).slice(0, 3)];
  const [red = 0, , blue = 255] = dot(22, 184);
  expect([red > 200, blue < 120]).toEqual([true, true]);
}, 60_000);

test("a number written one digit to a box is found; letters that are read otherwise than drawn are told", async () => {
  const { run, write, read } = await application({ shipped });
  const number = "123456789";
  const bytes = await pdf("Page", 3, ({ context }, [one, two, three]) => {
    for (const page of [one, two])
      for (const [i, digit] of [...number].entries())
        page?.drawText(digit, { x: 20 + 14 * i, y: 100, size: 12 });
    draw(one, number, 300);
    // a font whose letters are drawings, which draw the words
    const font = context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" });
    const letter = context.stream(`1000 0 d0 BT /H 200 Tf (${number}) Tj ET`);
    const drawn = {
      ...{ Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1000, 1000] },
      ...{ FontMatrix: [0.1, 0, 0, 0.1, 0, 0], FirstChar: 65, LastChar: 65, Widths: [1000] },
      Encoding: { Type: "Encoding", Differences: [65, "a"] },
      CharProcs: { a: context.register(letter) },
      Resources: { Font: { H: font } },
    };
    three?.node.setFontDictionary(name("D"), context.register(context.obj(drawn as never)));
    const text = context.stream("BT /D 1 Tf 20 100 Td (A) Tj ET");
    three?.node.addContentStream(context.register(text));
    // a photo in the drawing itself, which says something
    const photo = `\xff\xd8\xff\xfe\0\x0b${number}\xff\xd9`;
    const inline = `q BI /W 1 /H 1 /CS /RGB /BPC 8 /F /DCT ID ${photo} EI Q`;
    const its = context.stream(Uint8Array.from(inline, (c) => c.charCodeAt(0)));
    two?.node.addContentStream(context.register(its));
  });
  await write("a.pdf", bytes);
  const made = await run.redactPdf({ file: `${AT}/a.pdf`, words: [number] });
  expect(made).toMatchObject({ found: 3, unread: "3" });
  const its = await read(made.uri as string);
  await expectGone(its, number);
  const drawn = await run.pagesToPictures({ file: made.uri as string, pages: "1-2", dots: 72 });
  for (const file of drawn.files ?? []) {
    const { data, width, height } = decode(await read(file));
    // the last digit's place
    const at = ((height - 104) * width + 20 + 14 * 8 + 3) * 3;
    expect(Math.max(...data.slice(at, at + 3))).toBeLessThan(40);
  }
}, 60_000);

test("a drawing made to be slow to search is not", async () => {
  const { run, write, read } = await application({ shipped });
  const bytes = await pdf("Page", 2, ({ context }, [one, two]) => {
    draw(one, SECRET, 300);
    const deep = `<<${"<<a>>".repeat(40)}`;
    two?.node.addContentStream(context.register(context.stream(deep)));
  });
  await write("a.pdf", bytes);
  const made = await run.redactPdf({ file: `${AT}/a.pdf`, words: [SECRET] });
  await expectGone(await read(made.uri as string));
}, 30_000);

test("a person writes the words, and may leave some places as they are", async () => {
  const { app, run, write, read } = await application({ shipped });
  await write(`${SECRET}.pdf`, await pdf(`${SECRET} on`, 2));
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model(view)?.dialog;
  const answer = (values: Record<string, string | boolean>) =>
    tab.act(view, "answer", { id: dialog().id, choice: "ok", values });
  const made = run.redactPdf({ file: `${AT}/${SECRET}.pdf`, choose: true });
  await tab.until(() => dialog()?.title === "Black Out in a PDF");
  await answer({ words: " ", whole: false, pick: false, name: "" });
  await tab.until(() => /Say which words/.test(dialog()?.problem ?? ""));
  await answer({ words: `${SECRET}\n`, whole: true, pick: true, name: "" });
  await tab.until(() => dialog()?.title === "Places to Black Out");
  const [places] = dialog().inputs;
  expect(places.value).toBe(`1 (1): ${SECRET} on 1\n2 (2): ${SECRET} on 2`);
  expect(places.help).toBe("A place whose line you delete stays readable.");
  await answer({ places: "" });
  await tab.until(() => dialog()?.problem);
  expect(dialog().problem).toBe("No place is left in the list, so nothing would be blacked out");
  await answer({ places: places.value.split("\n")[1] });
  // the name of the file said it too
  expect(await made).toMatchObject({ uri: `${AT}/…, blacked out.pdf` });
  const texts = await textsOf(await read(`${AT}/…, blacked out.pdf`));
  expect(texts[0]).toBe(`${SECRET} on 1`);
  expect(texts[1]).not.toContain(SECRET);
}, 60_000);

test("who answered the dialog is told which words were not found, whatever started it", async () => {
  const { app, run, write } = await application({ shipped });
  await write("offer.pdf", await pdf(`${SECRET} on`, 1));
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  // as a viewer's menu runs it: the call names no page
  const made = run.redactPdf({ file: `${AT}/offer.pdf`, choose: true });
  await tab.until(() => tab.model(view)?.dialog?.title === "Black Out in a PDF");
  const values = { words: `${SECRET}\nBrant,`, whole: false, pick: false, name: "" };
  await tab.act(view, "answer", { id: tab.model(view)?.dialog.id, choice: "ok", values });
  expect(await made).toMatchObject({ missing: ["Brant,"] });
  await tab.until(() => JSON.stringify(tab.model(view)).includes("Not found: Brant,"));
  expect(JSON.stringify(tab.model(view))).toContain('"warning"');
}, 60_000);
