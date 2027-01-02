// The PDF fragment on its own test application (statewalker-platform#338): the fragment and what
// it requires (system.files' FileContent), with system.l10n and system.workbench. Tested through
// the runtime: a PDF opens in its viewer (system.files' Open), named by its path, the page's
// viewer given its URI; a stranger opens none. The document is drawn in the page (its client
// half, tests of the page).

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { command, declare, defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import filesRuntime from "@statewalker/system.files";
import { FilesInfo, OpenResource, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { type PageTool, PageTools } from "../src/api.js";
import pdf from "../src/index.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const DOC = "resource://notes/docs/report.pdf";
/** The smallest PDF: one empty page. */
const PDF = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj
trailer << /Root 1 0 R >>
%%EOF
`;

async function pdfRuntime() {
  const app = await testApplication([l10n, workbench, files, pdf], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("a PDF opens in its viewer, named by its path, the page's viewer given its URI", async () => {
  const { app, run } = await pdfRuntime();
  await run(WriteFile, { uri: DOC, text: PDF });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: DOC });
  await tab.until(() => tab.model(surfaceId)?.title);
  expect(tab.model(surfaceId).title).toBe("docs/report.pdf");
  // its surface holds the page's PDF viewer, its data this document's URI and revision
  expect(tab.components(surfaceId).map((c: Json) => c.component)).toContain("PdfViewer");
  const { uri, rev, labels } = tab.model(surfaceId);
  expect(uri).toBe(DOC);
  expect(labels["viewer.page"]).toBe("Page");
  // a changed file has another revision, by which the page reads it again
  await run(WriteFile, { uri: DOC, text: `${PDF}\n` });
  await tab.until(() => tab.model(surfaceId).rev !== rev);
}, 60_000);

test("a stranger opens no PDF", async () => {
  const { app, run } = await pdfRuntime();
  await run(WriteFile, { uri: DOC, text: PDF });
  await expect(app.runAs("mallory", OpenResource, { uri: DOC })).rejects.toThrow();
}, 60_000);

test("a PDF has a preview in its details, drawn by the page; a list is told nothing", async () => {
  const { run } = await pdfRuntime();
  await run(WriteFile, { uri: DOC, text: PDF });
  const { files: details } = await run(FilesInfo, { uris: [DOC], detailed: true });
  expect(details[0].preview).toEqual({ uri: DOC, mime: "application/pdf" });
  const { files: list } = await run(FilesInfo, { uris: [DOC] });
  expect(list).toEqual([]);
}, 60_000);

test("what is drawn on the pages goes to the command of another fragment, which the viewer has a button for", async () => {
  const given: Json[] = [];
  const Take = declare("org.example.areas").command("take", {
    title: "Take",
    input: s.strict({
      file: s.string(),
      areas: s.optional(s.array(s.object({ page: s.integer() }))),
      strokes: s.optional(s.array(s.object({ page: s.integer() }))),
      choose: s.boolean(),
    }),
  });
  const runs = [{ label: "Take", command: Take.id }];
  const tools: PageTool[] = [
    { draws: "boxes", label: "Mark", runs },
    { draws: "lines", label: "Draw", runs },
  ];
  const taker = defineFragment({
    id: "org.example.areas",
    contributes: [
      command(Take, async (_, input) => void given.push(input)),
      provide(PageTools, { level: "workspace", create: () => ({ tools: async () => tools }) }),
    ],
  });
  const app = await testApplication([l10n, workbench, files, pdf, taker], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri: DOC, text: PDF });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: DOC });
  await tab.until(() => tab.model(surfaceId)?.tools);
  expect(tab.model(surfaceId).tools).toEqual(tools);
  const areas = [{ page: 1, left: 1, top: 2, width: 3, height: 4 }];
  await tab.act(surfaceId, "drawn", { command: Take.id, areas });
  const strokes = [{ page: 1, points: [1, 2, 3, 4] }];
  await tab.act(surfaceId, "drawn", { command: Take.id, strokes });
  // the page names no other command than those
  await tab.act(surfaceId, "drawn", { command: WriteFile.id, areas });
  expect(given).toEqual([
    { file: DOC, areas, choose: true },
    { file: DOC, strokes, choose: true },
  ]);
}, 60_000);
