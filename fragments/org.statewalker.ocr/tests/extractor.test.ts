// The Worker that takes the pictures out of a file, called here as a module: what a page's pictures
// become, whatever way a scanner stored them, and that only the page asked for is decoded.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getDocumentProxy } from "unpdf";
import { beforeEach, expect, test, vi } from "vitest";
import { work } from "../src/extractor.js";
import { type Extract, type Head, LIMITS } from "../src/limits.js";
import { grayFromBits, smaller } from "../src/pixels.js";
import { converse } from "../src/ranges.js";

// the pictures here are of a few pixels
const { smallest } = LIMITS;
beforeEach(() => {
  LIMITS.smallest = 1;
});

type Picture = { head: Head; pixels: Uint8Array };
/** What the server part takes of the Worker, `most` frames at most, and the ranges it gave. */
async function talk(its: Extract, bytes: Uint8Array, most = Number.POSITIVE_INFINITY) {
  const all: Picture[] = [];
  const ranges: number[][] = [];
  await converse<Head>(
    {
      ask: async (_, args) => {
        const [, start, length] = args as [string, number, number];
        ranges.push([start, length]);
        return bytes.slice(start, start + length);
      },
    },
    { work },
    its,
    { token: "", size: bytes.length },
    10_000,
    async (head, pixels) => all.push({ head, pixels }) < most,
  );
  return { all, ranges };
}
const frames = async (its: Extract, bytes: Uint8Array) => (await talk(its, bytes)).all;

/** A PDF of pages, each its content and its pictures (dictionary, data) named /I0, /I1. */
function pdf(
  pages: { content: string; pictures: [string, number[]][] }[],
  table = false,
): Uint8Array {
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
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")];
  const places = objects.map((object, i) => {
    const at = parts.reduce((sum, part) => sum + part.length, 0);
    parts.push(Buffer.from(`${i + 1} 0 obj\n`), object, Buffer.from("\nendobj\n"));
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  const end = parts.reduce((sum, part) => sum + part.length, 0);
  // without its table PDF.js looks through the whole file
  if (table)
    parts.push(
      Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.join("")}`),
    );
  parts.push(
    Buffer.from(
      `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\n${table ? `startxref\n${end}\n` : ""}%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}
const GRAY = "/ColorSpace/DeviceGray/BitsPerComponent 8";
const at = (x: number, y: number, name: string, w = 50, h = 10) =>
  `q ${w} 0 0 ${h} ${x} ${y} cm /${name} Do Q\n`;
const values = ({ pixels }: Picture) => [...pixels];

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
  expect(all.map((f) => f.head)).toMatchObject([
    { page: 1, width: 4, height: 2 },
    { page: 1, width: 2, height: 2 },
    { page: 1, width: 2, height: 1 },
    { page: 1, width: 8, height: 1 },
    { page: 1, end: true },
  ]);
  expect(values(all[0] as Picture)).toEqual([255, 0, 255, 0, 0, 255, 0, 255]);
  expect(values(all[1] as Picture)).toEqual([0, 80, 160, 255]);
  expect(values(all[2] as Picture)).toEqual([255, 0]);
  expect(values(all[3] as Picture)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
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
  expect(all.map((f) => f.head)).toMatchObject([
    // from the foot of the lower strip to the top of the upper one
    { page: 1, width: 40, height: 40, place: [50, 0, 0, 20, 0, 70] },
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
  await talk({ kind: "pdf", pages: [1] }, file(), 1);
  await vi.waitFor(() => expect(destroy).toHaveBeenCalledTimes(2));
});

test("the pages asked for, one by one; one without a picture ends at once", async () => {
  const page = (v: number) => ({
    content: at(0, 0, "I0"),
    pictures: [[`/Width 1/Height 1${GRAY}`, [v]]] as [string, number[]][],
  });
  const file = pdf([page(1), { content: "", pictures: [] }, page(3)]);
  const all = await frames({ kind: "pdf", pages: [2, 3] }, file);
  expect(all.map((f) => f.head)).toMatchObject([
    { page: 2, end: true },
    { page: 3, width: 1, height: 1 },
    { page: 3, end: true },
  ]);
  // one that is not there is met only when it is its turn
  expect((await frames({ kind: "pdf", pages: [1, 9] }, file)).map((f) => f.head)).toMatchObject([
    { page: 1, width: 1, height: 1 },
    { page: 1, end: true },
    { failed: expect.any(String) },
  ]);
});

test("only what the pages asked for need of a large PDF is read", async () => {
  // pictures that pack badly, 1 MB each
  const side = 1024;
  const noise = (seed: number) =>
    Array.from({ length: side * side }, (_, i) => (i * (seed + 7) * 2654435761) >>> 24);
  const file = pdf(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((seed) => ({
      content: at(0, 0, "I0"),
      pictures: [[`/Width ${side}/Height ${side}${GRAY}`, noise(seed)]],
    })),
    true,
  );
  const { all, ranges } = await talk({ kind: "pdf", pages: [2, 5] }, file);
  expect(all.map((f) => f.head)).toMatchObject([
    { page: 2, width: side, height: side },
    { page: 2, end: true },
    { page: 5, width: side, height: side },
    { page: 5, end: true },
  ]);
  // grays are rounded
  const pixels = all[2]?.pixels as Uint8Array;
  expect(noise(5).filter((value, i) => Math.abs(value - (pixels[i] as number)) > 1)).toEqual([]);
  const read = ranges.reduce((sum, [, length = 0]) => sum + length, 0);
  expect(read).toBeLessThan(3 * side * side);
  expect(file.length).toBeGreaterThan(9 * side * side);
}, 20_000);

test("what can't be read is said", async () => {
  const damaged = readFileSync(join(import.meta.dirname, "fixtures/scan.png")).subarray(0, 500);
  const failed = [{ failed: expect.any(String) }];
  const heads = async (kind: Extract["kind"], bytes: Uint8Array) =>
    (await frames({ kind, pages: [1] }, bytes)).map((f) => f.head);
  expect(await heads("picture", damaged)).toEqual(failed);
  expect(await heads("pdf", new Uint8Array(20))).toEqual(failed);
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
