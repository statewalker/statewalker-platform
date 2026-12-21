// The JavaScript fragment on its own test application (statewalker-platform#338): the fragment and
// what it requires (system.files' Text view), with system.l10n and system.workbench. Tested through
// the runtime: a TypeScript file's syntax tree, its JavaScript without types, minified, and its
// Markdown summary, as renditions (the runtime's `open`), following the file's writes.

import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import javascript from "../src/index.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const SOURCE = `// adds two numbers
export function add(a: number, b: number): number {
  return a + b;
}
`;

async function javascriptRuntime() {
  const app = await testApplication([l10n, workbench, files, javascript], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const open = (uri: string) => app.host.api("runtime", app.runtime, "open", uri) as Promise<Json>;
  return { app, run, open };
}

test("a TypeScript file's syntax tree, its JavaScript, minified, and its summary", async () => {
  const { run, open } = await javascriptRuntime();
  await run(WriteFile, { uri: "resource://notes/add.ts", text: SOURCE });

  const ast = await open("resource+ast://notes/add.ts");
  expect(ast.mime).toBe("application/vnd.lezer.tree+json");
  expect(ast.body).toMatchObject({ type: "Script", from: 0, to: SOURCE.length });
  expect(JSON.stringify(ast.body)).toContain('"FunctionDeclaration"');

  const js = await open("resource+org.statewalker.javascript.javascript://notes/add.ts");
  expect(js.mime).toBe("text/javascript");
  expect(js.body).toContain("export function add(a, b)");
  expect(js.body).not.toContain(": number");

  const min = await open("resource+org.statewalker.javascript.minified://notes/add.ts");
  expect(min.body).not.toContain("adds two numbers");
  expect(min.body.length).toBeLessThan(js.body.length);

  const md = await open("resource+org.statewalker.javascript.markdown://notes/add.ts");
  expect(md.mime).toBe("text/markdown");
  expect(md.body).toContain("add");
  expect(md.body).toContain(SOURCE.trim());
}, 60_000);

test("the renditions follow the file's writes, and only for its sources", async () => {
  const { run, open } = await javascriptRuntime();
  const JS = "resource+org.statewalker.javascript.javascript://notes/add.ts";
  await run(WriteFile, { uri: "resource://notes/add.ts", text: SOURCE });
  expect((await open(JS)).body).toContain("a + b");
  await run(WriteFile, {
    uri: "resource://notes/add.ts",
    text: "export const sub = (a: number, b: number) => a - b;\n",
  });
  expect((await open(JS)).body).toContain("a - b");
  // a text file is no source: it has no syntax tree
  await run(WriteFile, { uri: "resource://notes/readme.txt", text: "hello" });
  await expect(open("resource+ast://notes/readme.txt")).rejects.toThrow();
}, 60_000);
