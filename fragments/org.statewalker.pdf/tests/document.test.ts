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
import { expect, test } from "vitest";
import { LIMITS, pdfDocument } from "../src/document.js";
import pdf from "../src/index.js";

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
  pdfDocument(bytes, limits).then(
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
  const document = await pdfDocument(report());
  expect(document.sections).toEqual([
    { key: "page-1", title: "Report", level: 1, place: { page: 1 } },
    { key: "page-3", title: "The end", level: 1, place: { page: 3 } },
  ]);
  expect(document.markdown("page-1")).toBe(
    "# Report\n\nThe first line of a long paragraph and its end.\n\nAnother one, further down.\n\n## Results\n\n- one\n- two\n1. first",
  );
  expect(document.markdown("page-3")).toBe("The last page");
  expect((await pdfDocument(report())).blocks()).toEqual(document.blocks());
});

test("numbered headings keep their numbers, and so does a list that is interrupted", async () => {
  const body = line("Some words in the size of the text of this page, and more of them.", 600);
  const document = await pdfDocument(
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
  expect((await pdfDocument(bytes)).markdown()).toBe("The first line of a paragraph.");
});

test("many lines and many sizes are put together in time", async () => {
  const start = performance.now();
  const lines = Array.from({ length: 60_000 }, () => "0 -0.01 Td (ab-) Tj").join("\n");
  const sizes = Array.from({ length: 20_000 }, (_, i) => `/F ${i + 1} Tf 0 -1 Td (a) Tj`).join(
    "\n",
  );
  await pdfDocument(pdfOf([`BT /F 10 Tf 50 700 Td ${lines} ET`, `BT 50 700 Td ${sizes} ET`]));
  expect(performance.now() - start).toBeLessThan(10_000);
}, 30_000);

test("the file's bytes stay the caller's", async () => {
  const bytes = report();
  await pdfDocument(bytes);
  expect(bytes.length).toBeGreaterThan(0);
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
  expect(await reasonOf(bytes, { ...LIMITS, size: 100 })).toBe("too-large");
  expect(await reasonOf(bytes, { ...LIMITS, pages: 2 })).toBe("too-large");
  expect(await reasonOf(bytes, { ...LIMITS, items: 3 })).toBe("too-large");
  expect(await reasonOf(bytes, { ...LIMITS, time: -1 })).toBe("too-large");
});

// The limit is a patch of the library (patches/unpdf.patch): this fails when a new version lost it.
test("a stream that unpacks to more than 32 MB is not unpacked", async () => {
  const after = Buffer.from(line("after", 700));
  const small = deflateSync(Buffer.concat([Buffer.alloc(1024 * 1024, " "), after]));
  expect((await pdfDocument(pdfOf([small]))).markdown()).toBe("after");
  const bomb = deflateSync(Buffer.concat([Buffer.alloc(300 * 1024 * 1024, " "), after]));
  const before = process.memoryUsage().rss;
  const start = performance.now();
  const read = await pdfDocument(pdfOf([bomb])).then(
    (document) => document.markdown(),
    (e) => e.reason,
  );
  expect(read).not.toContain("after");
  expect(performance.now() - start).toBeLessThan(5000);
  expect(process.memoryUsage().rss - before).toBeLessThan(250 * 1024 * 1024);
}, 30_000);

test("an application's agent reads a PDF as Markdown", async () => {
  const files = withServer(filesRuntime, filesServer);
  const app = await testApplication([l10n, workbench, files, pdf], { owner: "alice" });
  // biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
  const run = app.run as (command: { id: string }, args?: object) => Promise<any>;
  const uri = "resource://notes/report.pdf";
  await run(WriteFile, { uri, base64: Buffer.from(report()).toString("base64") });
  expect(await run(ReadDocument, { uri, section: "page-3" })).toMatchObject({
    markdown: "The last page",
  });
}, 60_000);
