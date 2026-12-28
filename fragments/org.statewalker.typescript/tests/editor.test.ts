// The TypeScript editor on the fragment's test application: a TypeScript or JavaScript file opens
// in it (above the files fragment's text editor), its text and the client half's component; typing
// is a shared draft, Save writes it; a viewer may not save. Markdown and other files keep theirs.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { TYPESCRIPT_EDITOR } from "../src/api.js";
import typescriptRuntime from "../src/index.js";
import { server as typescriptServer } from "../src/server.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
const typescript = withServer(typescriptRuntime, typescriptServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const FILE = "resource://notes/web/src/main.ts";

async function editorRuntime() {
  const app = await testApplication([l10n, workbench, files, typescript], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("a TypeScript file opens in the TypeScript editor: its text, Save writes what was typed", async () => {
  const { app, run } = await editorRuntime();
  await run(WriteFile, { uri: FILE, text: "export const a = 1;\n" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: FILE });
  await tab.until(() => tab.model(surfaceId)?.text === "export const a = 1;\n");
  const body = tab.components(surfaceId).find((c: Json) => c.id === "body") as Json;
  expect(body.component).toBe(TYPESCRIPT_EDITOR);
  expect(body.uri).toBe(FILE);
  expect(tab.model(surfaceId).title).toBe("web/src/main.ts");

  expect((await tab.write(surfaceId, "/text", "export const a = 2;\n")).ok).toBe(true);
  expect((await tab.act(surfaceId, "save")).ok).toBe(true);
  expect((await run(ReadFile, { uri: FILE })).text).toBe("export const a = 2;\n");
  await tab.until(() => /Saved/.test(tab.model(surfaceId).status));
}, 60_000);

test("JavaScript and JSX open in it too; other files keep their editors", async () => {
  const { app, run } = await editorRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const componentOf = async (uri: string) => {
    const { surfaceId } = await run(OpenResource, { uri });
    await tab.until(() => tab.components(surfaceId).some((c: Json) => c.id === "body"));
    return (tab.components(surfaceId).find((c: Json) => c.id === "body") as Json).component;
  };
  for (const name of ["app.js", "view.tsx", "lib.mjs"]) {
    const uri = `resource://notes/${name}`;
    await run(WriteFile, { uri, text: "export {};\n" });
    expect(await componentOf(uri), name).toBe(TYPESCRIPT_EDITOR);
  }
  await run(WriteFile, { uri: "resource://notes/data.json", text: "{}" });
  expect(await componentOf("resource://notes/data.json")).toBe("CodeEditor");
}, 60_000);

test("a member who may only read the file reads it in the editor and may not save", async () => {
  const { app, run } = await editorRuntime();
  await run(WriteFile, { uri: FILE, text: "export const a = 1;\n" });
  await app.call("share", "bob", "editor");
  await app.call("setRules", [{ path: FILE, mode: "read", user: "bob" }]);
  const tab = new Subscriber("bob", await app.connect("bob"));
  const { surfaceId } = await app.runAs("bob", OpenResource, { uri: FILE });
  await tab.until(() => tab.model(surfaceId)?.text === "export const a = 1;\n");
  await tab.write(surfaceId, "/text", "changed");
  expect((await tab.act(surfaceId, "save")).ok).toBe(false);
  expect((await run(ReadFile, { uri: FILE })).text).toBe("export const a = 1;\n");
}, 60_000);
