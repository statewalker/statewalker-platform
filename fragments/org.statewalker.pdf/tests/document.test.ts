// A PDF read as a document: a section for each page, its lines put back into paragraphs, headings
// and lists; files that are none, are locked, or are made to harm their reader.

import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import "@statewalker/core.host.node/backends";
import { PDFDocument, PDFHexString, PDFName } from "@cantoo/pdf-lib";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import { inMemory } from "@statewalker/fragment.ocr/ranges-worker";
import filesRuntime from "@statewalker/system.files";
import { ReadDocument, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test, vi } from "vitest";
import { pdfDocument } from "../src/document.js";
import pdfRuntime from "../src/index.js";
import { KEPT } from "../src/kept.js";
import { LIMITS } from "../src/pages.js";
import { pagesOf } from "../src/read.js";
import { server } from "../src/server.js";
import { threads } from "./loader.js";

/** The document in `bytes`, read here and not in a Worker. */
const documentIn = async (bytes: Uint8Array, limits = LIMITS) =>
  pdfDocument(await pagesOf(inMemory(bytes), limits));

/** A PDF of pages drawn by `contents`, and an outline entry for the last. */
function pdfOf(
  contents: (string | Buffer)[],
  { trailer = "", outline = "", page = "", font = "" } = {},
): Uint8Array {
  const kids = contents.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  const objects: (string | Buffer)[] = [
    `<</Type/Catalog/Pages 2 0 R/Outlines 4 0 R>>`,
    `<</Type/Pages/Kids[${kids}]/Count ${contents.length}>>`,
    font || "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    outline
      ? `<</First ${5 + contents.length * 2} 0 R/Last ${5 + contents.length * 2} 0 R>>`
      : "<<>>",
  ];
  contents.forEach((content, i) => {
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]${page}/Contents ${6 + i * 2} 0 R/Resources<</Font<</F 3 0 R>>>>>>`,
    );
    const packed = typeof content !== "string";
    objects.push(
      Buffer.concat([
        Buffer.from(
          `<</Length ${content.length}${packed ? "/Filter/FlateDecode" : ""}>>\nstream\n`,
        ),
        Buffer.from(content as string),
        Buffer.from("\nendstream"),
      ]),
    );
  });
  if (outline)
    objects.push(`<</Title(${outline})/Parent 4 0 R/Dest[${3 + contents.length * 2} 0 R/Fit]>>`);
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")];
  let at = parts[0]?.length ?? 0;
  const offsets = objects.map((object, i) => {
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      Buffer.from(object as string),
      Buffer.from("\nendobj\n"),
    ]);
    const start = at;
    parts.push(part);
    at += part.length;
    return start;
  });
  const table = offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<</Size ${objects.length + 1}/Root 1 0 R${trailer}>>\nstartxref\n${at}\n%%EOF`,
    ),
  );
  return new Uint8Array(Buffer.concat(parts));
}
const line = (text: string, y: number, size = 10) =>
  `BT /F ${size} Tf 50 ${y} Td (${text}) Tj ET\n`;
const reasonOf = (bytes: Uint8Array, limits = LIMITS) =>
  documentIn(bytes, limits).then(
    () => undefined,
    (e) => e.reason ?? e,
  );

const report = () =>
  pdfOf(
    [
      line("Report", 750, 20) +
        line("The first line of a long para-", 700) +
        line("graph and its end.", 688) +
        line("Another one, further down.", 650) +
        line("Results", 620, 14) +
        line("- one", 600) +
        line("- two", 588) +
        line("1. first", 570),
      "",
      line("The last page", 700),
    ],
    { outline: "The end" },
  );

test("a section for each page that has text, with its paragraphs, headings and lists", async () => {
  const document = await documentIn(report());
  expect(document.sections).toEqual([
    { key: "page-1", title: "Report", level: 1, place: { page: 1 } },
    { key: "page-3", title: "The end", level: 1, place: { page: 3 } },
  ]);
  expect(document.markdown("page-1")).toBe(
    "# Report\n\nThe first line of a long paragraph and its end.\n\nAnother one, further down.\n\n## Results\n\n- one\n- two\n1. first",
  );
  expect(document.markdown("page-3")).toBe("The last page");
  expect((await documentIn(report())).blocks()).toEqual(document.blocks());
});

test("numbered headings keep their numbers, and so does a list that is interrupted", async () => {
  const body = line("Some words in the size of the text of this page, and more of them.", 600);
  const document = await documentIn(
    pdfOf([
      line("1. Introduction", 750, 16) +
        line("2. Methods", 700, 16) +
        body +
        line("1. first", 560) +
        line("2. second", 540) +
        line("between", 500) +
        line("3. third", 460),
    ]),
  );
  expect(document.sections[0]?.title).toBe("1. Introduction");
  expect(document.markdown().split("\n").filter(Boolean)).toEqual([
    "# 1. Introduction",
    "# 2. Methods",
    "Some words in the size of the text of this page, and more of them.",
    "1. first",
    "2. second",
    "between",
    "3\\. third",
  ]);
});

test("a page stored turned is read as it is shown", async () => {
  const turned = (text: string, x: number) => `BT /F 10 Tf 0 1 -1 0 ${x} 50 Tm (${text}) Tj ET\n`;
  const bytes = pdfOf([turned("The first line of a para-", 100) + turned("graph.", 112)], {
    page: "/Rotate 90",
  });
  expect((await documentIn(bytes)).markdown()).toBe("The first line of a paragraph.");
});

test("words set one by one are one line, and cells far from each other are not", async () => {
  const words = [
    ["had", 50],
    ["been", 72],
    ["repaired", 98],
    ["far", 400],
  ] as const;
  // each of its own width and a little slanted, as on a page that lay askew
  const drawn = words
    .map(
      ([word, x], i) => `BT /F 1 Tf ${10 + i} 0.1 -0.1 10 ${x} ${600 + i / 10} Tm (${word}) Tj ET`,
    )
    .join("\n");
  const { pages } = await pagesOf(inMemory(pdfOf([drawn])), LIMITS);
  expect(pages[0]?.map((p) => p.text)).toEqual(["had been repaired", "far"]);
});

test("recognized lines of about one height are one text, a much higher one is a heading", async () => {
  const lines = [
    ["Letter of the keeper", 30, 700],
    ["The keeper reported that", 12.5, 640],
    ["the lamp had been", 15.4, 620],
    ["repaired and that", 12, 600],
  ] as const;
  const drawn = lines
    .map(([text, size, y]) => `BT /F ${size} Tf 50 ${y} Td (${text}) Tj ET`)
    .join("\n");
  const read = async (content: string) => (await documentIn(pdfOf([content]))).markdown();
  expect(await read(`/Recognized BMC q 3 Tr ${drawn} Q EMC`)).toBe(
    "# Letter of the keeper\n\nThe keeper reported that the lamp had been repaired and that",
  );
  // what was typed so is meant so
  expect(await read(drawn)).toContain("# the lamp had been");
});

test("the marks of a tagged page are not counted as its text, and have an end too", async () => {
  const marked = (text: string, times: number) =>
    `${"/Span BMC ".repeat(times)}BT /F 10 Tf 50 700 Td (${text}) Tj ET${" EMC".repeat(times)}`;
  const read = (times: number) =>
    pagesOf(inMemory(pdfOf([marked("Tagged", times)])), { ...LIMITS, items: 2 });
  expect((await read(2)).pages[0]?.map(({ text }) => text)).toEqual(["Tagged"]);
  await expect(read(5)).rejects.toMatchObject({ reason: "too-large" });
});

test("what is written in the fields of a form is read, after the field's name", async () => {
  const document = await PDFDocument.create();
  const page = document.addPage([300, 400]);
  page.drawText("Order", { x: 20, y: 380, size: 10 });
  const form = document.getForm();
  const at = (y: number) => ({ x: 100, y, width: 120, height: 20 });
  const field = (name: string, y: number, text?: string) => {
    const its = form.createTextField(name);
    if (text) its.setText(text);
    its.addToPage(page, at(y));
    return its;
  };
  field("who", 340, "Weber");
  const named = field("day", 130, "Monday").acroField.getWidgets()[0];
  named?.dict.set(PDFName.of("TU"), PDFHexString.fromText("The day you would like"));
  field("phone", 310);
  field("secret", 280, "hush").enablePassword();
  const gift = form.createCheckBox("gift");
  gift.addToPage(page, at(250));
  gift.check();
  const way = form.createRadioGroup("way");
  way.addOptionToPage("post", page, at(220));
  way.addOptionToPage("fetch", page, at(190));
  way.select("fetch");
  const size = form.createDropdown("size");
  size.setOptions(["small", "large"]);
  size.select("large");
  size.addToPage(page, at(160));
  const text = (await documentIn(await document.save())).markdown();
  expect(text).toContain("who: Weber");
  expect(text).toContain("The day you would like: Monday");
  expect(text).toContain("gift: ✓");
  expect(text).toContain("way: fetch");
  expect(text).toContain("size: large");
  expect(text).not.toMatch(/phone|hush|#/);
});

test("many lines and many sizes are put together in time", async () => {
  const start = performance.now();
  const lines = Array.from({ length: 60_000 }, () => "0 -0.01 Td (ab-) Tj").join("\n");
  const sizes = Array.from({ length: 20_000 }, (_, i) => `/F ${i + 1} Tf 0 -1 Td (a) Tj`).join(
    "\n",
  );
  await documentIn(pdfOf([`BT /F 10 Tf 50 700 Td ${lines} ET`, `BT 50 700 Td ${sizes} ET`]));
  expect(performance.now() - start).toBeLessThan(10_000);
}, 30_000);

test("a page that is damaged leaves the others to read", async () => {
  const drawn = [line("One", 700), line("Two", 700), line("Three", 700)];
  const parts = Buffer.from(pdfOf(drawn)).toString("latin1").split("/MediaBox[");
  /** What stands in a page's own object is no PDF. */
  const broken = (...pages: number[]) =>
    new Uint8Array(
      Buffer.from(
        parts.reduce(
          (all, part, n) => `${all}${pages.includes(n) ? ")MediaBox[" : "/MediaBox["}${part}`,
        ),
        "latin1",
      ),
    );
  const { pages } = await pagesOf(inMemory(broken(2)), LIMITS);
  expect(pages.map((page) => page.map((p) => p.text))).toEqual([["One"], [], ["Three"]]);
  expect(await reasonOf(broken(1, 2, 3))).toBe("damaged");
});

test("widths for more characters than a font can have don't keep the reader busy", async () => {
  // where 2^53 begins, adding one changes nothing; one from 0, or before it, is only very long
  for (const from of [2 ** 53, 0, -(2 ** 53)])
    for (const widths of [`/W[${from} ${2 ** 53} 500]`, `/W2[${from} ${2 ** 53} -1000 500 880]`]) {
      const font = `<</Type/Font/Subtype/Type0/BaseFont/A/Encoding/Identity-V/DescendantFonts[<</Type/Font/Subtype/CIDFontType2/BaseFont/A/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>${widths}/CIDToGIDMap/Identity/FontDescriptor<</Type/FontDescriptor/FontName/A/Flags 4/FontBBox[0 0 1 1]/ItalicAngle 0/Ascent 1/Descent 0/CapHeight 1/StemV 1>>>>]>>`;
      const { pages } = await pagesOf(inMemory(pdfOf([line("One", 700)], { font })), {
        ...LIMITS,
        time: 5000,
      });
      expect(pages).toHaveLength(1);
    }
});

test("no PDF, and one that is locked", async () => {
  expect(await reasonOf(Buffer.from("text"))).toBe("damaged");
  const zeros = "0".repeat(64);
  expect(
    await reasonOf(
      pdfOf([line("x", 700)], {
        trailer: `/ID[<00><00>]/Encrypt<</Filter/Standard/V 1/R 2/P -1/O<${zeros}>/U<${zeros}>>>`,
      }),
    ),
  ).toBe("protected");
});

test("more than the limits is refused", async () => {
  const bytes = report();
  expect(await reasonOf(bytes, { ...LIMITS, pages: 2 })).toBe("too-large");
  expect(await reasonOf(bytes, { ...LIMITS, items: 3 })).toBe("too-large");
  expect(await reasonOf(bytes, { ...LIMITS, paragraphs: 3 })).toBe("too-large");
  expect(await reasonOf(bytes, { ...LIMITS, time: -1 })).toBe("too-large");
});

// The limit is a patch of the library (patches/unpdf.patch): this fails when a new version lost it.
// The time is held against a stream just under the limit, read on the same machine under the same
// load: a fixed time fails on a busy one.
test("a stream that unpacks to more than 32 MB is not unpacked", async () => {
  const after = Buffer.from(line("after", 700));
  const small = deflateSync(Buffer.concat([Buffer.alloc(1024 * 1024, " "), after]));
  expect((await documentIn(pdfOf([small]))).markdown()).toBe("after");
  const patient = { ...LIMITS, time: 60_000 };
  const allowed = pdfOf([deflateSync(Buffer.concat([Buffer.alloc(31 * 1024 * 1024, " "), after]))]);
  const allowedStart = performance.now();
  expect((await documentIn(allowed, patient)).markdown()).toBe("after");
  const allowedTime = performance.now() - allowedStart;
  const bomb = deflateSync(Buffer.concat([Buffer.alloc(300 * 1024 * 1024, " "), after]));
  const before = process.memoryUsage().rss;
  const start = performance.now();
  const read = await documentIn(pdfOf([bomb]), patient).then(
    (document) => document.markdown(),
    (e) => e.reason,
  );
  expect(read).not.toContain("after");
  expect(performance.now() - start).toBeLessThan(4 * allowedTime);
  expect(process.memoryUsage().rss - before).toBeLessThan(250 * 1024 * 1024);
}, 120_000);

/** What `server.read` takes: its context, and the file, which it asks for by ranges. */
const lent = (loader: unknown, bytes: Uint8Array) =>
  [
    {
      loader,
      appRuntime: "alice/test",
      ask: async (_: string, [, start, length]: [string, number, number]) =>
        bytes.slice(start, start + length),
    } as never,
    { token: "", size: bytes.length },
  ] as const;

/** A PDF of pages with a picture each, named /P. */
function withPictures(contents: string[], picture: string): Uint8Array {
  const dict = `/Type/XObject/Subtype/Image/Width 1024/Height 1024/ColorSpace/DeviceRGB/BitsPerComponent 8`;
  const stream = (dict: string, data: string) =>
    `<<${dict}/Length ${data.length}>>\nstream\n${data}\nendstream`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Kids[${contents.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}]/Count ${contents.length}>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ...contents.flatMap((content, i) => [
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents ${5 + i * 3} 0 R/Resources<</Font<</F 3 0 R>>/XObject<</P ${6 + i * 3} 0 R>>>>>>`,
      stream("", content),
      stream(dict, picture),
    ]),
  ];
  let text = "%PDF-1.7\n";
  const places = objects.map((object, i) => {
    const at = text.length;
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  return Buffer.from(
    `${text}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.join("")}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${text.length}\n%%EOF`,
  );
}

/** An application with the fragment, on a host with a Worker Loader or without. */
async function application(loader?: ReturnType<typeof threads>["loader"]) {
  const files = withServer(filesRuntime, filesServer);
  const pdf = withServer(pdfRuntime, server);
  const app = await testApplication([l10n, workbench, files, pdf], {
    owner: "alice",
    ...(loader ? { bindings: { loader } } : {}),
  });
  // biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
  const run = app.run as (command: { id: string }, args?: object) => Promise<any>;
  const uri = "resource://notes/report.pdf";
  const write = (bytes: Uint8Array) =>
    run(WriteFile, { uri, base64: Buffer.from(bytes).toString("base64") });
  return { app, run, uri, write };
}

test("an application's agent reads a PDF as Markdown, in a Worker that is then ended", async () => {
  const { loader, running } = threads();
  const { run, uri, write } = await application(loader);
  await write(report());
  expect(await run(ReadDocument, { uri, section: "page-3" })).toMatchObject({
    markdown: "The last page",
  });
  await write(Buffer.from("text"));
  await expect(run(ReadDocument, { uri })).rejects.toThrow("damaged");
  // scanned pages hold a picture and no text
  await write(pdfOf(["0 0 100 100 re f", ""]));
  await expect(run(ReadDocument, { uri })).rejects.toThrow("no-text");
  await vi.waitFor(() => expect(running.size).toBe(0), KEPT.rest + 5000);
}, 60_000);

test("a Worker reads one PDF after the other, of one app runtime, until it refused one", async () => {
  const { loader, running } = threads();
  /** Reads a PDF; the Workers that are there then. */
  const read = async (bytes: Uint8Array, appRuntime = "alice/test") => {
    const [context, file] = lent(loader, bytes);
    const answer = await server.read({ ...(context as object), appRuntime } as never, file);
    return { answer, workers: [...running] };
  };
  const { workers: first } = await read(report());
  expect(first).toHaveLength(1);
  const again = await read(report());
  expect(again.answer).toHaveProperty("pages");
  expect(again.workers).toEqual(first);
  // another's file is read by another Worker
  const others = await read(report(), "bob/test");
  expect(others.answer).toHaveProperty("pages");
  await vi.waitFor(() => expect([...running]).toHaveLength(1));
  expect([...running]).not.toEqual(first);
  expect((await read(Buffer.from("text"), "bob/test")).answer).toEqual({ reason: "damaged" });
  await vi.waitFor(() => expect(running.size).toBe(0));
}, 30_000);

test.each([true, false])(
  "a Worker that ends at a later PDF is not that PDF's fault: another reads it (told: %s)",
  async (tells) => {
    const { loader, running } = threads({ tells });
    await server.read(...lent(loader, report()));
    const [context, file] = lent(loader, report());
    const { ask } = context as { ask: (op: string, args: unknown[]) => Promise<Uint8Array> };
    let ended = 0;
    const ending = async (op: string, args: unknown[]) => {
      if (!ended++) for (const worker of running) await worker.terminate();
      return ask(op, args);
    };
    const read = await server.read({ ...(context as object), ask: ending } as never, file, {
      time: 500,
      perMB: 0,
    });
    expect(read).toHaveProperty("pages");
    expect(ended).toBe(2);
  },
  30_000,
);

test("a host without a Worker Loader says that it reads no PDF", async () => {
  const { run, uri, write } = await application();
  await write(report());
  await expect(run(ReadDocument, { uri })).rejects.toThrow("not-on-this-host");
}, 60_000);

/** Pictures in pictures, ten in each, `depth` times: PDF.js draws the last ten to the `depth`. */
function nested(depth: number): Uint8Array {
  const base = 6;
  const names = Array.from({ length: 10 }, (_, i) => i);
  const first = pdfOf(["/X0 Do"]);
  const forms = Array.from({ length: depth * 10 }, (_, i) => {
    const next = (Math.floor(i / 10) + 1) * 10;
    const last = next >= depth * 10;
    const inner = last ? "q Q" : names.map((n) => `/X${n} Do `).join("");
    const resources = last
      ? ""
      : `/Resources<</XObject<<${names.map((n) => `/X${n} ${base + 1 + next + n} 0 R`).join("")}>>>>`;
    return `<</Type/XObject/Subtype/Form/BBox[0 0 1 1]${resources}/Length ${inner.length}>>\nstream\n${inner}\nendstream`;
  });
  // the page's own resources name the first of them; PDF.js puts a file without a table together
  const text = Buffer.from(first)
    .toString("latin1")
    .replace("<</Font<</F 3 0 R>>>>", `<</XObject<</X0 ${base + 1} 0 R>>>>`)
    .replace(/xref[\s\S]*$/, "");
  return Buffer.from(
    `${text}${forms.map((form, i) => `${base + 1 + i} 0 obj\n${form}\nendobj\n`).join("")}trailer\n<</Root 1 0 R>>\n%%EOF`,
    "latin1",
  );
}

test("a PDF that keeps its reader busy is stopped, and the host goes on", async () => {
  const { loader, running } = threads();
  const { run, uri, write } = await application(loader);
  let ticks = 0;
  const ticking = setInterval(() => ticks++, 20);
  const start = performance.now();
  expect(await server.read(...lent(loader, nested(12)), { time: 500, perMB: 0 })).toEqual({
    reason: "too-large",
  });
  clearInterval(ticking);
  expect(performance.now() - start).toBeLessThan(10_000);
  expect(ticks).toBeGreaterThan(50);
  await vi.waitFor(() => expect(running.size).toBe(0));
  // the next one is read
  await write(report());
  expect((await run(ReadDocument, { uri })).sections).toHaveLength(2);
}, 60_000);

test("a file too large is refused before it is read", async () => {
  const { loader, running } = threads();
  const [context] = lent(loader, new Uint8Array(0));
  const read = server.read(context, { token: "", size: LIMITS.size + 1 });
  expect(await read).toEqual({ reason: "too-large" });
  expect(running.size).toBe(0);
});

test("the loader's own failure is said, and the next PDF is read", async () => {
  const broken = {
    get: () => {
      throw new Error("no more Workers");
    },
  };
  const read = (loader: unknown) => server.read(...lent(loader, report()));
  expect(await read(broken)).toHaveProperty("reason");
  expect(await read(threads().loader)).toHaveProperty("pages");
}, 30_000);

test("the storage's failure is no fault of the PDF: it is not said to be damaged", async () => {
  const { loader, running } = threads();
  const [context, file] = lent(loader, report());
  const ask = async () => {
    throw new Error("away");
  };
  await expect(server.read({ ...(context as object), ask } as never, file)).rejects.toThrow("away");
  await vi.waitFor(() => expect(running.size).toBe(0));
}, 30_000);

test("of a large PDF only its text is read, not its pictures", async () => {
  const picture = "x".repeat(3 * 1024 * 1024);
  const pages = [1, 2, 3, 4].map((n) => `${line(`Page ${n}`, 700)}/P Do`);
  // each page's picture stands in the file after its content
  const file = withPictures(pages, picture);
  let read = 0;
  const source = inMemory(file);
  const { pages: found } = await pagesOf(
    {
      size: source.size,
      get(start, end) {
        read += end - start;
        return source.get(start, end);
      },
    },
    LIMITS,
  );
  expect(found.map(([first]) => first?.text)).toEqual(["Page 1", "Page 2", "Page 3", "Page 4"]);
  expect(file.length).toBeGreaterThan(12 * 1024 * 1024);
  expect(read).toBeLessThan(1024 * 1024);
});

test("a PDF of many pages is not asked for all at once: a storage has so many streams", async () => {
  const { loader } = threads();
  const [context, file] = lent(
    loader,
    withPictures(
      Array.from({ length: 400 }, (_, i) => line(`Page ${i + 1}`, 700)),
      "x".repeat(40_000),
    ),
  );
  const { ask } = context as { ask: (op: string, args: unknown[]) => Promise<Uint8Array> };
  let [now, most] = [0, 0];
  const slow = async (op: string, args: unknown[]) => {
    most = Math.max(most, ++now);
    await new Promise((next) => setTimeout(next, 2));
    now--;
    return ask(op, args);
  };
  const read = await server.read({ ...(context as object), ask: slow } as never, file);
  expect(read).toMatchObject({ pages: { length: 400 } });
  expect(most).toBeGreaterThan(1);
  expect(most).toBeLessThanOrEqual(8);
}, 30_000);

test("a PDF that a browser printed, with its fonts packed in it, is read", async () => {
  const printed = readFileSync(new URL("./fixtures/printed.pdf", import.meta.url));
  const { pages } = await pagesOf(inMemory(printed), LIMITS);
  expect(pages.map(([first]) => first?.text)).toEqual([
    "Plan",
    "Rooms",
    "The kitchen deposit is paid.",
  ]);
});

test("a slow storage is no fault of the PDF, and a small one is asked for once", async () => {
  const { loader, running } = threads();
  const slowly = (bytes: Uint8Array, ms: number) => {
    const [context, file] = lent(loader, bytes);
    const { ask } = context as { ask: (op: string, args: unknown[]) => Promise<Uint8Array> };
    const slow = vi.fn(async (op: string, args: unknown[]) => {
      await new Promise((next) => setTimeout(next, ms));
      return ask(op, args);
    });
    return { slow, read: { ...(context as object), ask: slow } as never, file };
  };
  // three times the time the PDF itself may take
  const small = slowly(report(), 1500);
  expect(await server.read(small.read, small.file, { time: 500, perMB: 0 })).toHaveProperty(
    "pages",
  );
  expect(small.slow).toHaveBeenCalledTimes(1);
  const large = slowly(
    withPictures(
      [1, 2, 3, 4].map((n) => line(`Page ${n}`, 700)),
      "x".repeat(3 * 1024 * 1024),
    ),
    300,
  );
  expect(await server.read(large.read, large.file, { time: 500, perMB: 0 })).toHaveProperty(
    "pages",
  );
  expect(large.slow.mock.calls.length).toBeGreaterThan(3);
  // one that never ends is given up, and not kept as a PDF that is too large
  const never = slowly(report(), 60_000);
  await expect(
    server.read(never.read, never.file, { time: 500, perMB: 0, storage: 500 }),
  ).rejects.toThrow("too slow");
  await vi.waitFor(() => expect(running.size).toBe(0));
}, 30_000);
