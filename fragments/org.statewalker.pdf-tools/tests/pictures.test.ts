// The commands on pictures, with the Workers they load: a PDF made smaller, pictures made a PDF, pages
// drawn (on Node, which reads what the application ships from a folder).

import { PDFDocument, type PDFObject, PDFRawStream, PDFString } from "@cantoo/pdf-lib";
import { decode, encode } from "fast-png";
import { expect, test } from "vitest";
import { jpegInfo } from "../src/jpeg.js";
import { scaled, unfiltered } from "../src/pixels.js";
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
  // a page's longest side is 400 points: 834 pixels at 150 an inch
  const sizes = (await images(bytes)).map((i) =>
    says(i, "Width", "Height", "Filter", "ColorSpace"),
  );
  expect(sizes.sort()).toEqual([
    ["120", "61", "/FlateDecode", "/DeviceRGB"],
    ["600", "300", "/DCTDecode", "/DeviceGray"],
    ["834", "751", "/DCTDecode", "/DeviceRGB"],
  ]);
  expect((await seen(bytes)).pages.map((p) => p.text)).toEqual(["Text 1", "Text 2"]);
  expect(String((await PDFDocument.load(bytes)).catalog.get(name("Lang")))).toBe("(en)");
  expect(await read(`${AT}/big.pdf`)).toEqual(big);
  // what is JPEG already becomes smaller still, and then no more
  const small = await run.compressPdf({ file: made.uri as string, level: "small", name: "s" });
  expect(small.after).toBeLessThan(0.8 * (small.before as number));
  await expect(run.compressPdf({ file: small.uri as string, level: "high" })).rejects.toThrow(
    "can't be made smaller",
  );
}, 60_000);

/** A JPEG, and the same with a turn in its EXIF block. */
async function jpegs(turn: number) {
  const { run, write, read } = await application();
  await write("p.png", photo(200, 100));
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
