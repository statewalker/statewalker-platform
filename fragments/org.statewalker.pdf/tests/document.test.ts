// A PDF read as a document: a section for each page, its lines put back into paragraphs, headings
// and lists; files that are none, are locked, or are made to harm their reader.

import { deflateSync } from "node:zlib";
import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { ReadDocument, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { getDocumentProxy } from "unpdf";
import { expect, test, vi } from "vitest";
import { pdfDocument } from "../src/document.js";
import pdfRuntime from "../src/index.js";
import { LIMITS } from "../src/pages.js";
import { pagesOf } from "../src/read.js";
import { server } from "../src/server.js";
import { threads } from "./loader.js";

/** The document in `bytes`, read here and not in a Worker. */
const documentIn = async (bytes: Uint8Array, limits = LIMITS) =>
  pdfDocument(await pagesOf(getDocumentProxy, bytes.slice(), limits));

/** A PDF of pages drawn by `contents`, and an outline entry for the last. */
function pdfOf(
  contents: (string | Buffer)[],
  { trailer = "", outline = "", page = "" } = {},
): Uint8Array {
  const kids = contents.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  const objects: (string | Buffer)[] = [
    `<</Type/Catalog/Pages 2 0 R/Outlines 4 0 R>>`,
    `<</Type/Pages/Kids[${kids}]/Count ${contents.length}>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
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

test("many lines and many sizes are put together in time", async () => {
  const start = performance.now();
  const lines = Array.from({ length: 60_000 }, () => "0 -0.01 Td (ab-) Tj").join("\n");
  const sizes = Array.from({ length: 20_000 }, (_, i) => `/F ${i + 1} Tf 0 -1 Td (a) Tj`).join(
    "\n",
  );
  await documentIn(pdfOf([`BT /F 10 Tf 50 700 Td ${lines} ET`, `BT 50 700 Td ${sizes} ET`]));
  expect(performance.now() - start).toBeLessThan(10_000);
}, 30_000);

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
test("a stream that unpacks to more than 32 MB is not unpacked", async () => {
  const after = Buffer.from(line("after", 700));
  const small = deflateSync(Buffer.concat([Buffer.alloc(1024 * 1024, " "), after]));
  expect((await documentIn(pdfOf([small]))).markdown()).toBe("after");
  const bomb = deflateSync(Buffer.concat([Buffer.alloc(300 * 1024 * 1024, " "), after]));
  const before = process.memoryUsage().rss;
  const start = performance.now();
  const read = await documentIn(pdfOf([bomb])).then(
    (document) => document.markdown(),
    (e) => e.reason,
  );
  expect(read).not.toContain("after");
  expect(performance.now() - start).toBeLessThan(5000);
  expect(process.memoryUsage().rss - before).toBeLessThan(250 * 1024 * 1024);
}, 30_000);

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
  await vi.waitFor(() => expect(running.size).toBe(0));
}, 60_000);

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
  expect(
    await server.read({ loader, appRuntime: "alice/test" } as never, nested(12), { time: 500 }),
  ).toEqual({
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

test("a file too large for a call between a host's parts is refused before it is read", async () => {
  const { loader, running } = threads();
  const read = server.read(
    { loader, appRuntime: "alice/test" } as never,
    new Uint8Array(LIMITS.size + 1),
  );
  expect(await read).toEqual({ reason: "too-large" });
  expect(running.size).toBe(0);
});

test("the loader's own failure is said, and the next PDF is read", async () => {
  const broken = {
    get: () => {
      throw new Error("no more Workers");
    },
  };
  const read = (loader: unknown) =>
    server.read({ loader, appRuntime: "alice/test" } as never, report());
  expect(await read(broken)).toHaveProperty("reason");
  expect(await read(threads().loader)).toHaveProperty("pages");
}, 30_000);
