// The commands an agent changes and makes documents with: who may, a version kept first, a
// file changed meanwhile, the pictures read as whoever asks, and what an approval shows.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import versionsRuntime from "@statewalker/fragment.doc-versions";
import { ListVersions, RestoreVersion } from "@statewalker/fragment.doc-versions/api";
import { server as versionsServer } from "@statewalker/fragment.doc-versions/server";
import filesRuntime from "@statewalker/system.files";
import {
  type DocumentEdit,
  EditDocument,
  NewDocument,
  ReadDocument,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { ReadCells } from "../src/api.js";
import office from "../src/index.js";

const uri = "resource://notes/letters/report.docx";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGNgYGD4DwABBAEAfbLI3wAAAABJRU5ErkJggg==";

async function start(withVersions = true) {
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(filesRuntime, filesServer),
      office,
      ...(withVersions ? [withServer(versionsRuntime, versionsServer)] : []),
    ],
    { owner: "alice" },
  );
  await app.call("share", "bob", "editor");
  await app.call("share", "carol", "viewer");
  await app.run(NewDocument, { uri, markdown: "# Prices\n\nTea costs 3 euros." });
  const read = async () => (await app.run(ReadDocument, { uri })).markdown;
  const base64 = async () => (await app.run(ReadFile, { uri, encoding: "base64" })).base64 ?? "";
  return { app, read, base64 };
}
const dearer: DocumentEdit = { do: "replace", section: "prices", old: "3 euros", new: "4 euros" };

test("a workbook, a table and a presentation are changed by the same command", async () => {
  const { app } = await start();
  const markdown = "# Offers\n\n## Prices\n\n| Name | Euros |\n| --- | --- |\n| Tea | 3 |\n";
  const [book, deck, table] = ["xlsx", "pptx", "csv"].map((e) => `resource://notes/a.${e}`) as [
    string,
    string,
    string,
  ];
  await app.run(NewDocument, { uri: book, markdown });
  await app.run(NewDocument, { uri: deck, markdown });
  await app.run(WriteFile, { uri: table, text: "Name,Euros\nTea,3\n" });
  const rows: DocumentEdit = { do: "add-rows", rows: [["Sum", "=SUM(B2:B2)"]] };
  expect(await app.runAs("bob", EditDocument, { uri: book, edits: [rows] })).toMatchObject({
    ...{ changed: 1, version: "kept", stale: 1 },
  });
  expect(await app.runAs("carol", ReadCells, { uri: book })).toEqual({
    ...{ sheets: ["Prices"], sheet: "Prices" },
    cells:
      "| | A | B |\n| --- | --- | --- |\n| 1 | Name | Euros |\n| 2 | Tea | 3 |\n| 3 | Sum | =SUM(B2:B2) |",
  });
  const cell: DocumentEdit = { do: "set-cells", cells: [{ cell: "B2", value: 4 }] };
  const changed = await app.run(EditDocument, { uri: table, edits: [cell] });
  expect(changed).toMatchObject({ changed: 1, version: "none" });
  expect(await app.run(ReadFile, { uri: table })).toMatchObject({ text: "Name,Euros\nTea,4\n" });
  const words: DocumentEdit = { do: "replace", section: "prices", old: "Tea", new: "Milk" };
  await app.run(EditDocument, { uri: deck, edits: [words] });
  expect((await app.run(ReadDocument, { uri: deck })).markdown).toMatch(/\| Milk +\| 3/);
  // each type refuses the changes of the others, and says its own
  for (const [at, edit, hint] of [
    [book, words, "set-cells"],
    [deck, cell, "replace"],
    [uri, cell, "set-cell"],
  ] as const)
    await expect(app.run(EditDocument, { uri: at, edits: [edit] })).rejects.toMatchObject({
      code: "cannot-change",
      message: expect.stringContaining(hint),
    });
  for (const [args, code] of [
    [{ uri: book, sheet: "None" }, "no-sheet"],
    [{ uri: book, range: "all" }, "no-range"],
    [{ uri: deck }, "not-a-table"],
    [{ uri: "resource://notes/none.xlsx" }, "not-a-table"],
  ] as const)
    await expect(app.run(ReadCells, args)).rejects.toMatchObject({ code });
}, 60_000);

test("a document is made from Markdown and changed, a version of it kept first", async () => {
  const { app, read } = await start();
  expect(await app.runAs("bob", EditDocument, { uri, edits: [dearer] })).toMatchObject({
    uri,
    changed: 1,
    version: "kept",
  });
  expect(await read()).toBe("# Prices\n\nTea costs 4 euros.");
  const { versions } = await app.run(ListVersions, { uri });
  expect(versions[0]).toMatchObject({ author: "bob" });
  await app.run(RestoreVersion, { uri, id: versions[0]?.id as string });
  expect(await read()).toBe("# Prices\n\nTea costs 3 euros.");
  await expect(app.run(NewDocument, { uri, markdown: "x" })).rejects.toMatchObject({
    code: "exists",
  });
}, 60_000);

test("what cannot be changed is left as it is, with the reason", async () => {
  const { app, base64 } = await start(false);
  const before = await base64();
  const edit = (edits: DocumentEdit[], at = uri, user = "alice") =>
    app.runAs(user, EditDocument, { uri: at, edits });
  await expect(edit([dearer, { ...dearer, old: "9 euros" }])).rejects.toMatchObject({
    code: "not-there",
    message: expect.stringContaining("edit 2"),
  });
  await expect(edit([dearer], uri, "carol")).rejects.toThrow();
  await app.run(WriteFile, { uri: "resource://notes/a.md", text: "3 euros" });
  await app.run(WriteFile, { uri: "resource://notes/bad.docx", text: "3 euros" });
  await expect(edit([dearer], "resource://notes/a.md")).rejects.toMatchObject({
    code: "not-a-document",
  });
  await expect(edit([dearer], "resource://notes/none.docx")).rejects.toMatchObject({
    code: "not-a-file",
  });
  await expect(edit([dearer], "resource://notes/bad.docx")).rejects.toMatchObject({
    code: "unreadable",
  });
  await expect(
    app.run(NewDocument, { uri: "resource://notes/a.dotx", markdown: "x" }),
  ).rejects.toMatchObject({ code: "not-a-document" });
  expect(await base64()).toBe(before);
  expect(await edit([dearer])).toMatchObject({ version: "none" });
}, 60_000);

test("changes asked for at once are made one after another", async () => {
  const { app, read } = await start(false);
  await Promise.all(
    ["one", "two", "three"].map((markdown) =>
      app.run(EditDocument, { uri, edits: [{ do: "add", markdown }] }),
    ),
  );
  expect((await read()).split("\n\n").slice(2).sort()).toEqual(["one", "three", "two"]);
}, 60_000);

test("with `chapters` each heading of the first level but the first begins a page", async () => {
  const { app } = await start(false);
  const uri = "resource://notes/book.docx";
  await app.run(NewDocument, { uri, markdown: "# A\n\n## a\n\n# B\n\n# C", chapters: true });
  const { base64 = "" } = await app.run(ReadFile, { uri, encoding: "base64" });
  const { unzipSync, strFromU8 } = await import("fflate");
  const xml = strFromU8(
    unzipSync(Buffer.from(base64, "base64"))["word/document.xml"] as Uint8Array,
  );
  expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(2);
  expect(xml.indexOf("pageBreakBefore")).toBeGreaterThan(xml.indexOf(">a<"));
}, 60_000);

test("a picture is found beside the document, and one that is not there is told", async () => {
  const { app } = await start(false);
  await app.run(WriteFile, { uri: "resource://notes/pictures/my dot.png", base64: PNG });
  const made = await app.run(NewDocument, {
    uri: "resource://notes/letters/new.docx",
    markdown: `![a](<../pictures/my dot.png>) ![b](resource://notes/pictures/my%20dot.png) ![c](https://a.b/c.png) ![d](data:image/png;base64,${PNG})`,
  });
  expect(made.left).toEqual(["the picture https://a.b/c.png (not found)"]);
}, 60_000);
