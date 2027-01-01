// The Portable Text fragment on its own test application (statewalker-platform#338): the fragment
// and what it requires (system.files' FileContent, system.l10n's L10n), with system.workbench.
// Tested through the runtime: a Markdown note opened in the rich-text editor (system.files' Open
// with this editor) shows its text and saves an edit to the file; a reader opens it to read. The
// Markdown <-> Portable Text conversion runs in the page (tests/markdown.test.ts).

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ID, LINKS_FROM_TOP, RUN_CELLS } from "../src/api.js";
import portableText from "../src/index.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const NOTE = "resource://notes/letter.md";
const EDITOR = `${ID}/editor`;

async function richTextRuntime() {
  const app = await testApplication([l10n, workbench, files, portableText], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("a note opened in the rich-text editor: its text, an edit saved to the file", async () => {
  const { app, run } = await richTextRuntime();
  await run(WriteFile, { uri: NOTE, text: "# Dear Ada\n\nHello.\n" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: NOTE, editor: EDITOR });
  await tab.until(() => tab.model(surfaceId)?.text);
  expect(tab.model(surfaceId)).toMatchObject({
    title: "letter.md",
    text: "# Dear Ada\n\nHello.\n",
  });
  expect(await tab.write(surfaceId, "/text", "# Dear Ada\n\nHello again.\n")).toEqual({ ok: true });
  expect(await tab.act(surfaceId, "save")).toEqual({ ok: true });
  expect((await run(ReadFile, { uri: NOTE })).text).toBe("# Dear Ada\n\nHello again.\n");
  await tab.until(() => /Saved/.test(tab.model(surfaceId).status));
}, 60_000);

test("the settings for links and cells reach the editor, which can still be written in", async () => {
  const { app, run } = await richTextRuntime();
  await run(WriteFile, { uri: NOTE, text: "# Dear Ada\n" });
  await run(SetSetting, { key: `${ID}/${LINKS_FROM_TOP}`, value: true });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: NOTE, editor: EDITOR });
  await tab.until(() => tab.model(surfaceId)?.text);
  expect(tab.model(surfaceId).options).toEqual({
    fromTop: "yes",
    source: "",
    cells: "ask",
    // what Markdown files open in where nothing else was chosen; no build makes a page of this one
    first: "yes",
    shows: "",
  });
  const body = tab.components(surfaceId).find((c) => c.id === "body");
  expect(body).toMatchObject({ fromTop: { "@path": "/options/fromTop" } });
  // cells run without a question only where the setting says so
  await run(SetSetting, { key: `${ID}/${RUN_CELLS}`, value: true });
  await tab.until(() => tab.model(surfaceId).options.cells === "");
  // another editor chosen for Markdown files: an open one hears of it
  await run(SetSetting, { key: "system.files/markdown-editor", value: "system.files/text-editor" });
  await tab.until(() => tab.model(surfaceId).options.first === "");
  // the page writes nothing of a component marked so
  expect(JSON.stringify(body)).not.toContain("readOnly");
}, 60_000);

test("a reader opens the note in the editor and changes nothing", async () => {
  const { app, run } = await richTextRuntime();
  await app.call("share", "carol", "read");
  await run(WriteFile, { uri: NOTE, text: "# Dear Ada\n" });
  const tab = new Subscriber("tab", await app.connect("carol"));
  const opened = await app.runAs("carol", OpenResource, { uri: NOTE, editor: EDITOR });
  const { surfaceId } = opened as Json;
  await tab.until(() => tab.model(surfaceId)?.text === "# Dear Ada\n");
  const typed = await tab.stub.write(surfaceId, "/text", "# Dear Bob\n");
  expect(typed).toMatchObject({ accepted: false, refusal: "not-writable" });
  const saved = await tab.stub.run(surfaceId, { name: "save", context: {} });
  expect(saved).toMatchObject({ accepted: false, refusal: "not-writable" });
  expect((await run(ReadFile, { uri: NOTE })).text).toBe("# Dear Ada\n");
}, 60_000);
