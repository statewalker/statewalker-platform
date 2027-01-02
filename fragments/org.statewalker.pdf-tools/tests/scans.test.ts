// A scan made searchable: recognized text laid over its pages, as PDF.js reads it there; and the
// command's job, with a recognition that answers as org.statewalker.ocr does (which its own tests
// and the kitchen sink run).

import { degrees, PDFDocument } from "@cantoo/pdf-lib";
import { type AnyFragment, adapter, defineFragment, withServer } from "@statewalker/core.sdk";
import { type PlacedLine, TextRecognition } from "@statewalker/fragment.ocr/api";
import pdfFragment from "@statewalker/fragment.pdf";
import { server as pdfServer } from "@statewalker/fragment.pdf/server";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import { decode, encode } from "fast-png";
import { getResolvedPDFJS } from "unpdf";
import { expect, test, vi } from "vitest";
import type { TextOfPage } from "../src/layer.js";
import { LIMITS } from "../src/limits.js";
import { work } from "../src/work.js";
import { AT, application, IN_WORKERD, withPdfium } from "./application.js";
import { inside, name, pdf, textsOf } from "./pdfs.js";

/** A line of words of one width, `tall` high, from (x, y) on. */
const line = (text: string, x: number, y: number, wide: number, tall: number): PlacedLine => {
  const words = text.split(" ");
  const each = 1 / words.length;
  return {
    at: [wide, 0, 0, tall, x, y],
    words: words.map((word, i) => [word, i * each, (i + 0.8) * each]),
  };
};
/** Two pages that hold a dark picture only, as scans do, the second turned, and one with text. */
const scan = () =>
  pdf("Typed", 3, async (document, [one, two]) => {
    const dark = encode({ width: 8, height: 8, channels: 1, data: new Uint8Array(64).fill(200) });
    const picture = await document.embedPng(dark);
    for (const page of [one, two]) {
      const key = page?.node.newXObject("Scan", picture.ref);
      const drawing = `q 300 0 0 400 0 0 cm ${key?.asString()} Do Q`;
      page?.node.set(name("Contents"), document.context.register(document.context.stream(drawing)));
    }
    two?.setRotation(degrees(90));
  });
const LINES: TextOfPage[] = [
  [
    1,
    [
      line("The keeper’s lamp", 30, 300, 120, 20),
      line("Привет, Ελλάδα naïve", 30, 250, 200, 12),
      line("most are so high", 30, 200, 120, 15),
    ],
  ],
  [2, [{ at: [0, 100, -10, 0, 60, 50], words: [["sideways", 0, 1]] }]],
];

async function laid(source: Uint8Array, pages: TextOfPage[]) {
  const files = [source, new TextEncoder().encode(JSON.stringify(pages))];
  let made = new Uint8Array();
  const count = await work(
    { do: "layer" },
    2,
    async (i) => files[i] as Uint8Array,
    LIMITS,
    async (its) => {
      made = its.bytes as typeof made;
    },
  );
  return { made, count };
}
/** Each piece of text on a page and where PDF.js sees it: its start, width and height. */
async function pieces(bytes: Uint8Array, page: number) {
  const { getDocument } = await getResolvedPDFJS();
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const { items } = await (await (await task.promise).getPage(page)).getTextContent();
  const all = items.flatMap((i) =>
    "str" in i && i.str.trim()
      ? [{ text: i.str, x: i.transform[4], y: i.transform[5], width: i.width, height: i.height }]
      : [],
  );
  await task.destroy();
  return all;
}

test("recognized text is where it stands in the picture, in every script, and typed pages stay", async () => {
  const source = await scan();
  const { made, count } = await laid(source, LINES);
  expect(count).toBe(2);
  const [one = "", two, three] = await textsOf(made);
  expect(one).toContain("The keeper’s lamp");
  expect(one).toContain("Привет, Ελλάδα naïve");
  expect(two).toBe("sideways");
  expect(three).toBe("Typed 3");
  const [first] = await pieces(made, 1);
  expect(first?.x).toBeCloseTo(30, 1);
  expect(first?.y).toBeCloseTo(300, 1);
  expect(first?.height).toBeCloseTo(20, 1);
  const keeper = (await pieces(made, 1)).find(({ text }) => text.startsWith("lamp"));
  if (keeper) expect(keeper.x).toBeCloseTo(110, 0);
  // neither drawn nor filled
  expect(await inside(made)).toContain("3 Tr");
  expect((await PDFDocument.load(made)).getPage(1).getRotation().angle).toBe(90);
});

test("other readers find the text too, each line as high as in the picture", async () => {
  const lines = ["The keeper reported that", "the lamp had been", "repaired and that"];
  const high = [12.5, 15.4, 12];
  const its = lines.map((text, i) => line(text, 30, 300 - i * 20, 200, high[i] as number));
  const { made } = await laid(await scan(), [[1, its]]);
  // Poppler takes a font for broken when these are names
  const all = await inside(made);
  expect(all).toMatch(/\/Registry \(Adobe\)\s*\/Ordering \(Identity\)/);
  const heights = (await pieces(made, 1)).map(({ height }) => Math.round(height * 10) / 10);
  expect(new Set(heights)).toEqual(new Set(high));
  // for org.statewalker.pdf, which reads lines of about one height as one text
  expect(all).toContain("/Recognized BMC");
});

test("the text of a full page takes less than 50 KB, and a page without any none", async () => {
  const source = await scan();
  let seed = 7;
  const word = () =>
    Array.from({ length: 6 }, () => {
      seed = (seed * 16807) % 2147483647;
      return String.fromCharCode((seed & 1 ? 0x61 : 0x430) + (seed % 26));
    }).join("");
  const lines = Array.from({ length: 60 }, (_, i) => {
    const its = line(Array.from({ length: 12 }, word).join(" "), 20.123, 390 - i * 6.111, 260.4, 5);
    return its;
  });
  const { made } = await laid(source, [[1, lines]]);
  expect(made.length - source.length).toBeLessThan(50_000);
  await expect(laid(source, [[1, []]])).rejects.toMatchObject({ reason: "no-text" });
});

/** A recognition that needs to be asked twice; `lines` undefined: there is none. */
function recognition(lines: TextOfPage[]): AnyFragment {
  let waiting = 1;
  return defineFragment({
    id: "org.statewalker.pdf-tools.tests-recognition",
    contributes: [
      adapter(TextRecognition, () => ({
        read: async () => undefined,
        prepare: async () => ({ waiting: waiting-- > 0 ? 1 : 0 }),
        places: async ({ pages = [] }) => lines.filter(([page]) => pages.includes(page)),
      })),
    ],
  });
}
const beside = (lines?: TextOfPage[]) => [
  jobs,
  withServer(pdfFragment, pdfServer),
  ...(lines ? [recognition(lines)] : []),
];

test("the command starts a job that makes the copy, beside a file of that name", async () => {
  const shipped = IN_WORKERD ? "" : `${await withPdfium()}/shipped`;
  const { app, run, write, read, names } = await application({ more: beside(LINES), shipped });
  const source = await scan();
  await write("scan.pdf", source);
  await write("scan, searchable.pdf", new Uint8Array([1]));
  const { job, pages } = await run.makeSearchable({ file: `${AT}/scan.pdf` });
  expect(pages).toBe(2);
  const done = await vi.waitFor(
    async () => {
      const its = await app.run(GetJob, { job });
      expect(its).toMatchObject({ status: "complete" });
      return its;
    },
    { timeout: 20_000, interval: 100 },
  );
  const uri = `${AT}/scan, searchable 2.pdf`;
  expect(JSON.stringify(done)).toContain("searchable 2.pdf");
  expect(await names()).toContain("scan, searchable 2.pdf");
  expect((await textsOf(await read(uri)))[0]).toContain("The keeper’s lamp");
  expect(await read(`${AT}/scan.pdf`)).toEqual(source);
  expect(await read(`${AT}/scan, searchable.pdf`)).toEqual(new Uint8Array([1]));
  if (IN_WORKERD) return;
  // the pages look as before; and a word is blacked out in the picture under it too
  const drawn = async (file: string) => {
    const { files = [] } = await run.pagesToPictures({ file, dots: 72 });
    return Promise.all(files.map(async (its) => decode(await read(its))));
  };
  expect(await drawn(uri)).toEqual(await drawn(`${AT}/scan.pdf`));
  const clean = await run.redactPdf({ file: uri, words: ["lamp"] });
  expect(clean.found).toBe(1);
  const [page] = await drawn(clean.uri as string);
  const gray = (x: number, y: number) =>
    page?.data[((400 - y) * page.width + x) * page.channels] as number;
  // the picture under it, from its first letter to its last, and nothing else
  for (const x of [112, 126, 138]) expect(gray(x, 310)).toBeLessThan(10);
  // up to the top of its letters, which are higher than most of the page's
  expect(gray(126, 319)).toBeLessThan(10);
  for (const [x, y] of [
    [80, 310],
    [160, 310],
    [125, 330],
    [125, 290],
  ] as const)
    expect(gray(x, y)).toBeGreaterThan(190);
}, 40_000);

test("a scan of more pages than are recognized is refused", async () => {
  const { run, write } = await application({ more: beside(LINES) });
  const empty = await PDFDocument.create();
  for (let i = 0; i <= 1000; i++) empty.addPage([100, 100]);
  await write("long.pdf", await empty.save());
  await expect(run.makeSearchable({ file: `${AT}/long.pdf` })).rejects.toMatchObject({
    code: "too-large",
    data: { pages: 1000 },
  });
}, 30_000);

test("a PDF with text on each page, and an application without recognition, are told", async () => {
  const { run, write } = await application({ more: beside(LINES) });
  await expect(run.makeSearchable({ file: `${AT}/a.pdf` })).rejects.toMatchObject({
    code: "no-scans",
  });
  await write("bad.pdf", new Uint8Array([1, 2, 3]));
  await expect(run.makeSearchable({ file: `${AT}/bad.pdf` })).rejects.toMatchObject({
    code: "damaged",
  });
  const without = await application({ more: beside() });
  await without.write("scan.pdf", await scan());
  await expect(without.run.makeSearchable({ file: `${AT}/scan.pdf` })).rejects.toMatchObject({
    code: "no-recognition",
  });
}, 30_000);
