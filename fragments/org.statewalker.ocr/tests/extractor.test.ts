// The Worker that takes the pictures out of a file, called here as a module: what a page's pictures
// become, whatever way a scanner stored them, and that only the page asked for is decoded.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getDocumentProxy } from "unpdf";
import { beforeEach, expect, test, vi } from "vitest";
import extractor from "../src/extractor.js";
import { type Frame, framesOf } from "../src/frames.js";
import { type Extract, LIMITS } from "../src/limits.js";
import { grayFromBits, smaller } from "../src/pixels.js";

// the pictures here are of a few pixels
const { smallest } = LIMITS;
beforeEach(() => {
  LIMITS.smallest = 1;
});

const ask = (its: Extract, body: Uint8Array) =>
  extractor.fetch(
    new Request("http://ocr/", {
      method: "POST",
      headers: { "x-ask": JSON.stringify(its) },
      body: body as BodyInit,
    }),
  );
async function frames(its: Extract, body: Uint8Array): Promise<Frame[]> {
  const { body: stream } = await ask(its, body);
  if (!stream) throw new Error("No stream");
  const from = framesOf(stream);
  const all: Frame[] = [];
  for (let next = await from.next(); next; next = await from.next()) all.push(next);
  return all;
}

/** A PDF of pages, each its content and its pictures (dictionary, data) named /I0, /I1. */
function pdf(pages: { content: string; pictures: [string, number[]][] }[]): Uint8Array {
  const objects: Buffer[] = [];
  const add = (object: string | Buffer) => objects.push(Buffer.from(object)) + 2;
  const stream = (dict: string, data: Buffer) =>
    Buffer.concat([
      Buffer.from(`<<${dict}/Length ${data.length}>>\nstream\n`),
      data,
      Buffer.from("\nendstream"),
    ]);
  const kids = pages.map(({ content, pictures }) => {
    const names = pictures.map(
      ([dict, data], i) =>
        `/I${i} ${add(stream(`/Type/XObject/Subtype/Image${dict}`, Buffer.from(data)))} 0 R`,
    );
    const contents = add(stream("", Buffer.from(content)));
    return add(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]/Contents ${contents} 0 R/Resources<</XObject<<${names.join(" ")}>>>>>>`,
    );
  });
  objects.unshift(
    Buffer.from("<</Type/Catalog/Pages 2 0 R>>"),
    Buffer.from(
      `<</Type/Pages/Kids[${kids.map((k) => `${k} 0 R`).join(" ")}]/Count ${kids.length}>>`,
    ),
  );
  return Buffer.concat([
    Buffer.from("%PDF-1.7\n"),
    ...objects.flatMap((o, i) => [Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from("\nendobj\n")]),
    Buffer.from(`trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\n%%EOF`),
  ]);
}
const GRAY = "/ColorSpace/DeviceGray/BitsPerComponent 8";
const at = (x: number, y: number, name: string, w = 50, h = 10) =>
  `q ${w} 0 0 ${h} ${x} ${y} cm /${name} Do Q\n`;
const values = ({ pixels }: Frame) => [...pixels];

test("a picture of bits, of grays, of colours and a stencil give their grays", async () => {
  const all = await frames(
    { kind: "pdf", pages: [1] },
    pdf([
      {
        content: at(0, 80, "I0") + at(0, 60, "I1") + at(0, 40, "I2") + at(0, 20, "I3"),
        pictures: [
          ["/Width 4/Height 2/ColorSpace/DeviceGray/BitsPerComponent 1", [0b10100000, 0b01010000]],
          [`/Width 2/Height 2${GRAY}`, [0, 80, 160, 255]],
          ["/Width 2/Height 1/ColorSpace/DeviceRGB/BitsPerComponent 8", [255, 255, 255, 0, 0, 0]],
          ["/Width 8/Height 1/ImageMask true/BitsPerComponent 1", [0b00001111]],
        ],
      },
    ]),
  );
  expect(all.map((f) => f.head)).toEqual([
    { page: 1, width: 4, height: 2 },
    { page: 1, width: 2, height: 2 },
    { page: 1, width: 2, height: 1 },
    { page: 1, width: 8, height: 1 },
    { page: 1, end: true },
  ]);
  expect(values(all[0] as Frame)).toEqual([255, 0, 255, 0, 0, 255, 0, 255]);
  expect(values(all[1] as Frame)).toEqual([0, 80, 160, 255]);
  expect(values(all[2] as Frame)).toEqual([255, 0]);
  expect(values(all[3] as Frame)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
});

test("the strips of a page are one picture, whatever their order; a picture beside is another", async () => {
  const strip = (v: number): [string, number[]] => [`/Width 2/Height 1${GRAY}`, [v, v]];
  const all = await frames(
    { kind: "pdf", pages: [1] },
    pdf([
      {
        content: at(0, 70, "I1") + at(0, 80, "I0") + at(60, 60, "I2", 30),
        pictures: [strip(10), strip(20), strip(30)],
      },
    ]),
  );
  expect(all.slice(0, -1).map(values)).toEqual([
    [10, 10, 20, 20],
    [30, 30],
  ]);
});

test("icons and lines are left out, once the strips are together", async () => {
  LIMITS.smallest = smallest;
  const wide = (h: number): [string, number[]] => [
    `/Width 40/Height ${h}${GRAY}`,
    Array(40 * h).fill(7),
  ];
  const all = await frames(
    { kind: "pdf", pages: [1] },
    pdf([
      {
        content: at(0, 80, "I0") + at(0, 70, "I1") + at(60, 10, "I2", 30),
        pictures: [wide(20), wide(20), wide(39)],
      },
    ]),
  );
  expect(all.map((f) => f.head)).toEqual([
    { page: 1, width: 40, height: 40 },
    { page: 1, end: true },
  ]);
});

test("PDF.js lets go of the file at its end, and when no more is wanted", async () => {
  const file = () =>
    pdf([{ content: at(0, 0, "I0"), pictures: [[`/Width 1/Height 1${GRAY}`, [1]]] }]);
  const task = (await getDocumentProxy(file())).loadingTask;
  const destroy = vi.spyOn(Object.getPrototypeOf(task), "destroy");
  await frames({ kind: "pdf", pages: [1] }, file());
  expect(destroy).toHaveBeenCalledTimes(1);
  const { body } = await ask({ kind: "pdf", pages: [1] }, file());
  const from = framesOf(body as ReadableStream<Uint8Array>);
  await from.next();
  await from.cancel();
  await vi.waitFor(() => expect(destroy).toHaveBeenCalledTimes(2));
});

test("the pages asked for, one by one; one without a picture ends at once", async () => {
  const page = (v: number) => ({
    content: at(0, 0, "I0"),
    pictures: [[`/Width 1/Height 1${GRAY}`, [v]]] as [string, number[]][],
  });
  const file = pdf([page(1), { content: "", pictures: [] }, page(3)]);
  const all = await frames({ kind: "pdf", pages: [2, 3] }, file);
  expect(all.map((f) => f.head)).toEqual([
    { page: 2, end: true },
    { page: 3, width: 1, height: 1 },
    { page: 3, end: true },
  ]);
  // a page that is not there is met only when it is its turn
  const { body } = await ask({ kind: "pdf", pages: [1, 9] }, file);
  const from = framesOf(body as ReadableStream<Uint8Array>);
  expect((await from.next())?.head).toMatchObject({ page: 1, width: 1 });
  expect((await from.next())?.head).toEqual({ page: 1, end: true });
  await expect(from.next()).rejects.toThrow();
});

test("what can't be read is said at once", async () => {
  const damaged = readFileSync(join(import.meta.dirname, "fixtures/scan.png")).subarray(0, 500);
  expect((await ask({ kind: "picture", pages: [1] }, damaged)).ok).toBe(false);
  expect((await ask({ kind: "pdf", pages: [1] }, new Uint8Array(20))).ok).toBe(false);
});

test("bits start each row at a byte; a large picture is halved until it fits", () => {
  expect([...grayFromBits([0b10000000, 0b10000000, 0, 0], 9, 2).data]).toEqual([
    255, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  const data = Uint8Array.from([0, 100, 9, 100, 200, 9]);
  expect(smaller({ width: 3, height: 2, data }, 5)).toEqual({
    width: 1,
    height: 1,
    data: Uint8Array.of(100),
  });
  expect(smaller({ width: 3, height: 2, data }, 6).data).toBe(data);
});
