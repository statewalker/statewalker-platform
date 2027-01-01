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
  await answer({ places: places.value.split("\n")[1] });
  // the name of the file said it too
  expect(await made).toMatchObject({ uri: `${AT}/…, blacked out.pdf` });
  const texts = await textsOf(await read(`${AT}/…, blacked out.pdf`));
  expect(texts[0]).toBe(`${SECRET} on 1`);
  expect(texts[1]).not.toContain(SECRET);
}, 60_000);
