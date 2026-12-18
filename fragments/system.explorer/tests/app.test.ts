// The explorer on its own test application (statewalker-platform#338): the fragment and what it
// requires (system.files' ProjectFiles and FileContent, system.workbench's Settings and Workbench,
// system.l10n's L10n; the runtime's Views). Tested through its commands, signed in through the
// edge: the tree shows the mounts and reveals a file, a file's properties, a file panel on a
// folder, a drop that copies, and a stranger refused.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import files from "@statewalker/system.files";
import { ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { Drop, NewPanel, Properties, Reveal, ShowExplorer } from "../src/api.js";
import explorer from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function explorerRuntime() {
  const app = await testApplication([l10n, workbench, files, explorer], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri: "resource://notes/docs/plan.md", text: "# Plan\n" });
  await run(WriteFile, { uri: "resource://notes/docs/todo.txt", text: "buy bread" });
  const tab = new Subscriber("tab", await app.connect());
  return { app, run, tab };
}

/** The rows' names, without a panel's ".." row. */
const names = (rows: Json[] | undefined) =>
  (rows ?? []).filter((r) => r.kind !== "up").map((r) => r.name);

test("the tree shows the mounts and reveals a file, selected, its folders open", async () => {
  const { run, tab } = await explorerRuntime();
  const { surfaceId } = await run(ShowExplorer);
  expect(surfaceId).toBe("explorer");
  await tab.until(() => names(tab.model(surfaceId)?.rows).includes("notes"));
  expect(await run(Reveal, { uri: "resource://notes/docs/todo.txt" })).toEqual({ ok: true });
  // its row comes selected, its folders open
  const todo = () =>
    tab
      .model(surfaceId)
      .rows?.find((r: Json) => r.uri === "resource://notes/docs/todo.txt" && r.selected);
  await tab.until(() => todo());
  expect(todo()).toMatchObject({ kind: "file", depth: 2 });
  expect(names(tab.model(surfaceId).rows)).toEqual(
    expect.arrayContaining(["notes", "docs", "plan.md", "todo.txt"]),
  );
  expect(tab.model(surfaceId).rows.filter((r: Json) => r.selected)).toHaveLength(1);
}, 60_000);

test("a file's properties, and a file panel on a folder", async () => {
  const { run, tab } = await explorerRuntime();
  const { surfaceId: props } = await run(Properties, { uri: "resource://notes/docs/todo.txt" });
  await tab.until(() => tab.model(props)?.uri === "resource://notes/docs/todo.txt");
  expect(tab.model(props)).toMatchObject({ isFile: true });
  expect(tab.model(props).lines.map((l: Json) => l.text)).toEqual(
    expect.arrayContaining(["Kind: file", "Size: 9 B", "Type: text/plain"]),
  );
  // Copy Path copies in the page, in the click: the file's URI, never a command on the runtime
  expect(tab.components(props).find((c) => c.id === "b_copy")).toMatchObject({
    component: "CopyButton",
    text: { "@path": "/uri" },
  });

  const { surfaceId: panel } = await run(NewPanel, { uri: "resource://notes/docs" });
  await tab.until(() => names(tab.model(panel)?.rows).length === 2);
  expect(names(tab.model(panel).rows).sort()).toEqual(["plan.md", "todo.txt"]);
}, 60_000);

test("a drop copies files where it lands, and a stranger is refused", async () => {
  const { app, run } = await explorerRuntime();
  expect(
    await run(Drop, {
      from: ["resource://notes/docs/plan.md"],
      to: "resource://notes",
      op: "copy",
    }),
  ).toMatchObject({ done: [expect.stringContaining("plan.md")] });
  expect((await run(ReadFile, { uri: "resource://notes/plan.md" })).text).toBe("# Plan\n");
  expect(
    (await run(ListFiles, { uri: "resource://notes/docs" })).entries.map((e: Json) => e.name),
  ).toContain("plan.md");
  await expect(app.runAs("mallory", ShowExplorer)).rejects.toThrow();
}, 60_000);
