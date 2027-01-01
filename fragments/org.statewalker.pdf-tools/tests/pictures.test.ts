// The commands on pictures, with the Workers they load: a PDF made smaller, pictures made a PDF, pages
// drawn (on Node, which reads what the application ships from a folder).

import {
  PDFDocument,
  type PDFObject,
  type PDFPage,
  PDFRawStream,
  type PDFRef,
  PDFString,
  rgb,
} from "@cantoo/pdf-lib";
import { decode, encode } from "fast-png";
import { expect, test } from "vitest";
import { reach } from "../src/compress.js";
import { jpegInfo } from "../src/jpeg.js";
import { LIMITS } from "../src/limits.js";
import { scaled, unfiltered } from "../src/pixels.js";
import { shown } from "../src/shown.js";
import { Source } from "../src/source.js";
import { AT, application, IN_WORKERD } from "./application.js";
import { name, pdf, seen } from "./pdfs.js";

/** A picture as a camera makes them: nothing in it repeats. Its left half is red, its right blue. */
function photo(width: number, height: number, channels = 3) {
  const data = new Uint8Array(width * height * channels);
  let seed = 7;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    const right = ((i / channels) | 0) % width >= width / 2;
    const main = channels === 1 ? right : i % channels === (right ? 2 : 0);
    data[i] = i % channels === 3 ? 255 : (main ? 200 : 20) + (seed % 30);
  }
  return encode({ width, height, data, channels });
}

const images = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes)).context
    .enumerateIndirectObjects()
    .map(([, its]) => its)
    .filter(
      (its: PDFObject): its is PDFRawStream =>
        its instanceof PDFRawStream && its.dict.get(name("Subtype")) === name("Image"),
    );
const says = (its: PDFRawStream | undefined, ...keys: string[]) =>
  keys.map((key) => String(its?.dict.get(name(key))));

test("compressed: fewer pixels, the text, the links and what is not surely kept as they were", async () => {
  const { run, write, read } = await application();
  const big = await pdf("Text", 2, async (d, [one, two]) => {
    if (!one || !two) return;
    one.setSize(300, 400);
    one.drawImage(await d.embedPng(photo(1000, 900)), { width: 200, height: 180 });
    const gray = d.context.flateStream(decode(photo(600, 300, 1)).data as Uint8Array, {
      Type: "XObject",
      Subtype: "Image",
      Width: 600,
      Height: 300,
      BitsPerComponent: 8,
      ColorSpace: "DeviceGray",
    });
    two.node.newXObject("Gray", d.context.register(gray));
    // one whose colours are read the other way round stays
    const turned = await d.embedPng(photo(120, 61));
    two.drawImage(turned, { width: 50, height: 50 });
    await turned.embed();
    (d.context.lookup(turned.ref) as PDFRawStream).dict.set(
      name("Decode"),
      d.context.obj([1, 0, 1, 0, 1, 0]),
    );
    d.catalog.set(name("Lang"), PDFString.of("en"));
  });
  await write("big.pdf", big);
  const made = await run.compressPdf({ file: `${AT}/big.pdf` });
  expect(made).toMatchObject({ uri: `${AT}/big, compressed.pdf`, pages: 2, before: big.length });
  const bytes = await read(made.uri as string);
  expect(bytes.length).toBe(made.after);
  // it is shown 200 points wide: 417 pixels at 150 an inch; the gray one is not shown, or who knows
  const sizes = (await images(bytes)).map((i) =>
    says(i, "Width", "Height", "Filter", "ColorSpace"),
  );
  expect(sizes.sort()).toEqual([
    ["120", "61", "/FlateDecode", "/DeviceRGB"],
    ["417", "375", "/DCTDecode", "/DeviceRGB"],
    ["600", "300", "/DCTDecode", "/DeviceGray"],
  ]);
  expect((await seen(bytes)).pages.map((p) => p.text)).toEqual(["Text 1", "Text 2"]);
  expect(String((await PDFDocument.load(bytes)).catalog.get(name("Lang")))).toBe("(en)");
  expect(await read(`${AT}/big.pdf`)).toEqual(big);
  // and smaller still, and then no more
  const small = await run.compressPdf({ file: `${AT}/big.pdf`, level: "small", name: "s" });
  expect(small.after).toBeLessThan(0.9 * (made.after as number));
  await expect(run.compressPdf({ file: small.uri as string, level: "high" })).rejects.toThrow(
    "can't be made smaller",
  );
}, 60_000);

test("the size a picture is shown at: read across cuts, or not relied on", async () => {
  const size = async (
    contents: string[],
    more: (d: PDFDocument, page: PDFPage, form: PDFRef) => void = () => undefined,
  ) => {
    const bytes = await pdf("Text", 1, (d, [page]) => {
      const { context } = d;
      const its = { Type: "XObject", Subtype: "Image", Width: 800, Height: 400 };
      const X = context.register(context.stream("", its));
      const form = context.register(
        context.stream("800 0 0 400 0 0 cm /X Do", {
          Type: "XObject",
          Subtype: "Form",
          BBox: [0, 0, 800, 400],
          Resources: { XObject: { X } },
        }),
      );
      if (!page) return;
      page.node.set(
        name("Resources"),
        context.obj({
          Font: {},
          XObject: contents.join().includes("/F Do") ? { X, F: form } : { X },
        }),
      );
      const parts = contents.map((each) => context.register(context.stream(each)));
      page.node.set(name("Contents"), context.obj(parts));
      more(d, page, form);
    });
    const source = await Source.open(bytes, LIMITS);
    return [...shown(source, reach(source).all).values()][0];
  };
  const small = "q 50 0 0 25 0 0 cm /X Do Q ";
  const large = " q 600 0 0 300 0 0 cm /X Do Q";
  expect(await size([small])).toEqual({ width: 50, height: 25 });
  expect(await size(["q 600 0 0 300 0 0", "cm /X Do Q"])).toEqual({ width: 600, height: 300 });
  expect(await size([`${small}BI /F /AHx ID 00>EI${large}`])).toMatchObject({ width: 600 });
  expect(await size([`${small}BI /W 1 ID \x01EI${large}`])).toBeUndefined();
  expect(await size([`${small}(never ends${large}`])).toBeUndefined();
  const tenth = "q 0.1 0 0 0.1 0 0 cm /F Do Q";
  expect(await size([tenth])).toEqual({ width: 80, height: 40 });
  // a note looks like what the page draws
  const note = { Type: "Annot", Subtype: "Stamp", Rect: [0, 0, 600, 300] };
  const noted = (d: PDFDocument, page: PDFPage, form: PDFRef) =>
    page.node.set(name("Annots"), d.context.obj([{ ...note, AP: { N: form } }]));
  expect(await size([tenth], noted)).toBeUndefined();
});

/** A JPEG, and the same with a turn in its EXIF block. */
async function jpegs(turn: number, width = 200) {
  const { run, write, read } = await application();
  await write("p.png", photo(width, width / 2));
  const bound = await run.picturesToPdf({ files: [`${AT}/p.png`], paper: "picture" });
  const made = await run.compressPdf({ file: bound.uri as string, level: "high" });
  const plain = (await images(await read(made.uri as string)))[0]?.contents as Uint8Array;
  const exif = Buffer.from(
    `ffe10022457869660000${"4d4d002a00000008"}${"0001"}${"01120003000000010006000000000000"}`,
    "hex",
  );
  exif[29] = turn;
  return { plain, turned: Buffer.concat([plain.slice(0, 2), exif, plain.slice(2)]) };
}

test("compressed: each picture stays readable at the size it is shown, whatever holds it", async () => {
  const { run, write, read } = await application();
  const { plain, turned } = await jpegs(6, 800);
  const broken = Buffer.from(turned);
  const table = broken.indexOf(Buffer.from("ffc4", "hex")) + 4;
  broken.fill(0xff, table, table + 20);
  const mixed = await pdf("Text", 3, async (d, pages) => {
    const { context } = d;
    const jpeg = (bytes: Uint8Array) =>
      context.register(
        context.stream(bytes, {
          Type: "XObject",
          Subtype: "Image",
          Width: 800,
          Height: 400,
          BitsPerComponent: 8,
          ColorSpace: "DeviceRGB",
          Filter: "DCTDecode",
        }),
      );
    // shown over more than its page, as one that several pages share; a page's small picture of
    // itself has this name too; one that can't be read; one that a pattern shows as well
    const form = context.stream("q 2 0 0 2 0 0 cm /Thumb Do Q", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, 1, 1],
      Resources: { XObject: { Thumb: jpeg(turned) } },
    });
    const tiled = jpeg(plain);
    const pattern = context.stream("400 0 0 200 0 0 cm /I Do", {
      PatternType: 1,
      BBox: [0, 0, 400, 200],
      Resources: { XObject: { I: tiled } },
    });
    const drawn = [context.register(form), jpeg(broken), tiled];
    const how = ["(a) b) pop (\\)) q 480 0 0 240 0 0 cm /X#31 Do Q", "90 0 0 45 0 0 cm /X1 Do"];
    pages.forEach((page, i) => {
      const text = how[i] ?? "BI /W 1 ID q 9 0 0 9 EI 9 0 0 9 0 0 cm /X1 Do";
      page.node.set(name("Contents"), context.register(context.stream(text)));
      page.node.newXObject("X1", drawn[i] as never);
      page.node.normalizedEntries().XObject.set(name("X1"), drawn[i] as never);
      page.node.set(name("Thumb"), jpeg(plain));
    });
    const resources = pages[2]?.node.Resources();
    resources?.set(name("Pattern"), context.obj({ P: context.register(pattern) }));
  });
  await write("m.pdf", mixed);
  const made = await run.compressPdf({ file: `${AT}/m.pdf`, level: "small" });
  const found = await images(await read(made.uri as string));
  expect(found.map((i) => says(i, "Width", "Height")).sort()).toEqual([
    ["800", "400"],
    ["800", "400"],
    ["800", "400"],
  ]);
  const same = (its: Uint8Array) => found.filter((i) => Buffer.compare(i.contents, its) === 0);
  expect([broken, plain, turned].map((its) => same(its).length)).toEqual([1, 0, 0]);
}, 60_000);

test("a PNG that holds more than its size says is refused", async () => {
  const { run, write } = await application();
  const good = Buffer.from(photo(5, 5));
  const at = good.indexOf("IDAT") - 4;
  // a second size, larger than the first, is not gone by; a little more than the size says is taken
  const twice = Buffer.concat([good.subarray(0, 33), good.subarray(8)]);
  twice.writeUInt32BE(20_000, 41);
  await write("twice.png", twice);
  expect(await run.picturesToPdf({ files: [`${AT}/twice.png`] })).toMatchObject({ pages: 1 });
  const more = Buffer.from(good);
  // its check sum is wrong
  more.writeUInt32BE(1, at + 8 + good.readUInt32BE(at) - 4);
  await write("more.png", more);
  expect(await run.picturesToPdf({ files: [`${AT}/more.png`] })).toMatchObject({ pages: 1 });
  const packed = new Blob([new Uint8Array(30_000_000)]).stream();
  const zip = packed.pipeThrough(new CompressionStream("deflate"));
  const data = Buffer.from(await new Response(zip).arrayBuffer());
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const end = good.subarray(at + 12 + good.readUInt32BE(at));
  const parts = [good.subarray(0, at), size, Buffer.from("IDAT"), data, Buffer.alloc(4), end];
  await write("bomb.png", Buffer.concat(parts));
  await expect(run.picturesToPdf({ files: [`${AT}/bomb.png`] })).rejects.toThrow(
    "bomb.png is damaged",
  );
}, 60_000);

test("pictures made a PDF: a page each, turned as the camera was, nothing lost", async () => {
  const { plain, turned } = await jpegs(6);
  expect(jpegInfo(plain)).toEqual({ width: 200, height: 100, colours: 3, turn: 1 });
  expect(jpegInfo(turned)).toEqual({ width: 200, height: 100, colours: 3, turn: 6 });
  const { run, write, read, names } = await application();
  await write("plain.jpg", plain);
  await write("turned.JPEG", turned);
  await write("see-through.png", photo(60, 90, 4));
  const files = ["turned.JPEG", "plain.jpg", "see-through.png"].map((f) => `${AT}/${f}`);
  const made = await run.picturesToPdf({ files });
  expect(made).toEqual({ uri: `${AT}/turned.pdf`, pages: 3 });
  const bytes = await read(made.uri as string);
  const sizes = (await PDFDocument.load(bytes)).getPages().map((p) => Object.values(p.getSize()));
  expect(sizes.map((s) => s.map(Math.round))).toEqual([
    [595, 842],
    [842, 595],
    [595, 842],
  ]);
  expect((await images(bytes)).some((i) => Buffer.compare(i.contents, turned) === 0)).toBe(true);
  const own = await run.picturesToPdf({ files: [`${AT}/turned.JPEG`], paper: "picture" });
  const [page] = (await PDFDocument.load(await read(own.uri as string))).getPages();
  expect(page?.getSize()).toEqual({ width: 48, height: 96 });
  await write("bad.png", Buffer.from("no picture"));
  const before = await names();
  await expect(run.picturesToPdf({ files: [`${AT}/plain.jpg`, `${AT}/bad.png`] })).rejects.toThrow(
    "bad.png is damaged, or is no PNG or JPEG picture",
  );
  await expect(run.picturesToPdf({})).rejects.toThrow("Select PNG or JPEG pictures first");
  expect(await names()).toEqual(before);
}, 60_000);

test("pages drawn as pictures, where the application ships PDFium", async () => {
  const none = await application();
  await expect(none.run.pagesToPictures({ file: `${AT}/a.pdf` })).rejects.toThrow(
    "where this application runs",
  );
  if (IN_WORKERD) return;
  const { mkdtempSync } = await import("node:fs");
  const { shipPdfium } = await import("../scripts/ship-pdfium.js");
  const folder = mkdtempSync(`${(await import("node:os")).tmpdir()}/pdf-tools-`);
  await shipPdfium(folder);
  const { run, write, read, names } = await application({ shipped: `${folder}/shipped` });
  const { turned } = await jpegs(6);
  await write("t.jpg", turned);
  const t = await run.picturesToPdf({ files: [`${AT}/t.jpg`], paper: "picture" });
  const made = await run.pagesToPictures({ file: t.uri as string });
  expect(made).toEqual({
    folder: `${AT}/t, pictures`,
    files: [`${AT}/t, pictures/t, page 1.png`],
  });
  const picture = decode(await read(made.files?.[0] as string));
  expect([picture.width, picture.height, picture.channels]).toEqual([100, 200, 3]);
  // turned to the right, what was left is above: red, then blue
  const at = (x: number, y: number) => [
    ...picture.data.slice((y * 100 + x) * 3, (y * 100 + x) * 3 + 3),
  ];
  const [above, below] = [at(50, 20), at(50, 180)] as [number[], number[]];
  expect(above[0]).toBeGreaterThan(150);
  expect(above[2]).toBeLessThan(90);
  expect(below[0]).toBeLessThan(90);
  expect(below[2]).toBeGreaterThan(150);
  const some = await run.pagesToPictures({
    file: `${AT}/b.pdf`,
    pages: "3, 1",
    format: "jpeg",
    dots: 72,
  });
  expect(some.files?.map((f) => f.split("/").at(-1))).toEqual(["b, page 3.jpg", "b, page 1.jpg"]);
  expect(jpegInfo(await read(some.files?.[0] as string))).toMatchObject({
    width: 302,
    height: 400,
  });
  // what a form was filled in with is drawn too
  const form = await pdf("Form", 1, (d, [page]) => {
    const field = d.getForm().createTextField("a");
    if (page)
      field.addToPage(page, { x: 0, y: 0, width: 150, height: 90, backgroundColor: rgb(1, 0, 0) });
  });
  await write("form.pdf", form);
  const filled = await run.pagesToPictures({ file: `${AT}/form.pdf`, dots: 72 });
  const page = decode(await read(filled.files?.[0] as string));
  expect([...page.data.slice((350 * page.width + 50) * 3).slice(0, 3)]).toEqual([255, 0, 0]);
  const before = await names();
  await expect(run.pagesToPictures({ file: `${AT}/b.pdf`, pages: "9" })).rejects.toThrow(
    "There is no page 9",
  );
  expect(await names()).toEqual(before);
}, 60_000);

test("pixels: made fewer by their mean, and rows unfiltered as PNG's", () => {
  const data = Uint8Array.from([0, 0, 0, 0, 100, 100, 100, 0, 50, 50, 50, 0, 50, 50, 50, 0]);
  expect([...scaled({ width: 2, height: 2, data }, 1).data]).toEqual([50, 50, 50, 255]);
  const same = scaled({ width: 2, height: 2, data }, 9);
  expect(same.data).toBe(data);
  const rows = Uint8Array.from([1, 5, 1, 1, 2, 1, 1, 1, 4, 1, 0, 0]);
  expect([...(unfiltered(rows, 3, 1) as Uint8Array)]).toEqual([5, 6, 7, 6, 7, 8, 7, 7, 8]);
  expect(unfiltered(Uint8Array.from([9, 0, 0, 0]), 3, 1)).toBeUndefined();
});
