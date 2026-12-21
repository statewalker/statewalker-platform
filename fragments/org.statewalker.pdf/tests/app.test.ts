// The PDF fragment on its own test application (statewalker-platform#338): the fragment and what
// it requires (system.files' FileContent), with system.l10n and system.workbench. Tested through
// the runtime: a PDF opens in its viewer (system.files' Open), named by its path, the page's
// viewer given its URI; a stranger opens none. The document is drawn in the page (its client
// half, tests of the page).

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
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
  // its surface holds the page's PDF viewer, for this document
  const viewer = tab.components(surfaceId).find((c: Json) => c.component === "PdfViewer");
  expect(viewer).toMatchObject({ uri: DOC });
}, 60_000);

test("a stranger opens no PDF", async () => {
  const { app, run } = await pdfRuntime();
  await run(WriteFile, { uri: DOC, text: PDF });
  await expect(app.runAs("mallory", OpenResource, { uri: DOC })).rejects.toThrow();
}, 60_000);
