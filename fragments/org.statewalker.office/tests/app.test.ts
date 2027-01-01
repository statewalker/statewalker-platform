// The office fragment on its own test application: an office file opens in the viewer of its kind,
// named by its uri and never by its bytes, and again under a new revision when it changes; the
// viewer's texts come in the member's language; a stranger opens nothing.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { DOCUMENT_VIEWER, SHEET_VIEWER, SLIDES_VIEWER } from "../src/api.js";
import office from "../src/index.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { LABELS } from "../src/labels.js";

const files = withServer(filesRuntime, filesServer);

async function officeRuntime() {
  const app = await testApplication([l10n, workbench, files, office], { owner: "alice" });
  // biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
  const run = app.run as (command: { id: string }, args?: object) => Promise<any>;
  return { app, run };
}

test("each kind of file opens in its viewer, by its uri; a write gives a new revision", async () => {
  const { app, run } = await officeRuntime();
  const tab = new Subscriber("tab", await app.connect());
  for (const [name, component] of [
    ["report.docx", DOCUMENT_VIEWER],
    ["old.DOC", DOCUMENT_VIEWER],
    ["budget.xlsx", SHEET_VIEWER],
    ["people.csv", SHEET_VIEWER],
    ["deck.pptx", SLIDES_VIEWER],
  ] as const) {
    const uri = `resource://notes/${name}`;
    await run(WriteFile, { uri, text: "secret bytes" });
    const { surfaceId } = await run(OpenResource, { uri });
    await tab.until(() => tab.model(surfaceId)?.rev);
    const model = tab.model(surfaceId);
    expect(model).toMatchObject({
      title: name,
      uri,
      labels: LABELS,
      // edited in its viewer by who may write it: the page tells the others
      editable: /\.docx$/.test(name),
    });
    expect(JSON.stringify(model)).not.toContain("secret");
    expect(tab.components(surfaceId)).toContainEqual({ id: "viewer", component });
    const before = model.rev;
    await run(WriteFile, { uri, text: "other bytes" });
    await tab.until(() => tab.model(surfaceId)?.rev !== before);
  }
}, 60_000);

test("a stranger opens no office file", async () => {
  const { app, run } = await officeRuntime();
  const uri = "resource://notes/report.docx";
  await run(WriteFile, { uri, text: "x" });
  await expect(app.runAs("mallory", OpenResource, { uri })).rejects.toThrow();
}, 60_000);

test("every text is translated in every language", () => {
  // the help pages are checked with every fragment's (the repository's tests/help.test.ts)
  const own = (texts: object) =>
    Object.keys(texts).filter((key) => !/^(help|error|providers)\./.test(key));
  for (const texts of [de, fr, ru]) expect(own(texts)).toEqual(Object.keys(LABELS));
});
