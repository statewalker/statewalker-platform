// The text of each kind of file comes from the chain that search uses, with the readers of the
// application: PDF, Word, Excel, web pages, and pictures whose words are recognized in the background.

import { readFileSync } from "node:fs";
import { defineFragment, provide, withServer } from "@statewalker/core.sdk";
import office from "@statewalker/fragment.office";
import pdf from "@statewalker/fragment.pdf";
import { server as pdfServer } from "@statewalker/fragment.pdf/server";
import {
  FileContent,
  MarkdownAdapter,
  NewDocument,
  WriteFile,
} from "@statewalker/system.files/api";
import { markdownDocument, Unreadable } from "@statewalker/system.files/content";
import { beforeAll, expect, test } from "vitest";
import { LIMITS } from "../src/fill.js";
import { D, model, N, start, withEngine } from "./app.js";

/** A PDF is read in a Worker of its own. Imported by its address: the build would else write the
 * types of a test of another fragment. */
const LOADER = new URL("../../org.statewalker.pdf/tests/loader.ts", import.meta.url).href;

beforeAll(withEngine);

/** As org.statewalker.ocr, which reads a picture in the background: no text until it is done. */
const scans = { ready: false };
const recognizes = defineFragment({
  id: "test.recognizes",
  contributes: [
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".png"],
      create: (resource) => ({
        async document() {
          if (!scans.ready) throw new Unreadable("recognizing");
          return markdownDocument("scan", (await resource.require(FileContent).text()) ?? "");
        },
      }),
    }),
  ],
});

test("PDF, Word, Excel, web pages and recognized pictures are read as documents", async () => {
  LIMITS.listedMs = 0;
  const { threads } = await import(LOADER);
  const { app, c, fill, sql, write } = await start(
    {
      files: ["notes/in"],
      tables: { bills: { fields: [{ name: "supplier", type: "text" }] } },
    },
    { "in/page.html": "<h1>Bill</h1>\n<p>\nsupplier: Web\n</p>\n" },
    { more: [office, withServer(pdf, pdfServer), recognizes], loader: threads().loader },
  );
  await app.run(NewDocument, { uri: `${N}/in/letter.docx`, markdown: "# Bill\n\nsupplier: Word" });
  await app.run(NewDocument, {
    uri: `${N}/in/costs.xlsx`,
    markdown: "# Costs\n\n| what | sum |\n| --- | --- |\n| Excelsior | 12 |",
  });
  const printed = new URL("../../org.statewalker.pdf/tests/fixtures/printed.pdf", import.meta.url);
  await app.run(WriteFile, {
    uri: `${N}/in/printed.pdf`,
    base64: readFileSync(printed).toString("base64"),
  });
  await write("in/scan.png", "supplier: Scanned");
  const { incomplete, files } = await c.status({ definition: D });
  expect(files).toBe(4);
  expect(incomplete).toContainEqual({
    uri: `${N}/in/scan.png`,
    state: "no text",
    problem: expect.stringContaining("recogni"),
  });
  await fill();
  expect(model.asked).toHaveLength(4);
  expect(model.asked.some((a) => a.user.includes("Excelsior"))).toBe(true);
  expect(
    await sql("select _file, supplier from bills where supplier is not null order by 1"),
  ).toEqual([
    ["notes/in/letter.docx", "Word"],
    ["notes/in/page.html", "Web"],
  ]);
  expect(await sql("select _file, state from _files where state <> 'done'")).toEqual([
    ["notes/in/scan.png", "no text"],
  ]);
  scans.ready = true;
  await write("in/scan.png", "supplier: Scanned now");
  await fill();
  expect(model.asked).toHaveLength(5);
  expect(await sql("select supplier from bills where _file like '%.png'")).toEqual([
    ["Scanned now"],
  ]);
}, 60_000);
