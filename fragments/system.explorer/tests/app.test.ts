// The explorer on its own test application (statewalker-platform#338): the fragment and what it
// requires (system.files' ProjectFiles and FileContent, system.workbench's Settings and Workbench,
// system.l10n's L10n; the runtime's Views). Tested through its commands, signed in through the
// edge: the tree shows the mounts and reveals a file, a file's properties, a file panel on a
// folder, a drop that copies, and a stranger refused.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.kernel";
import { connectionViewOf } from "@statewalker/core.kernel/views";
import filesRuntime from "@statewalker/system.files";
import { ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { Drop, NewPanel, Properties, Reveal, ShowExplorer } from "../src/api.js";
import explorer from "../src/index.js";

// system.files' halves are built apart: its runtime half and its server part, paired
const files = withServer(filesRuntime, filesServer);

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

test("files dropped from the computer are uploaded where they land, in the tree and in a panel", async () => {
  const { run, tab } = await explorerRuntime();
  const base64 = (text: string) => Buffer.from(text).toString("base64");
  // the tree: onto a folder
  const { surfaceId: tree } = await run(ShowExplorer);
  await tab.until(() => names(tab.model(tree)?.rows).includes("notes"));
  await tab.act(tree, "drop", {
    files: [{ name: "a.txt", base64: base64("from the desktop") }],
    to: "resource://notes/docs",
  });
  const read = async (uri: string) =>
    (await run(ReadFile, { uri }).catch(() => undefined))?.text as string | undefined;
  /** The text at `uri` once it is `text` (the drop's upload runs detached). */
  const written = async (uri: string, text: string) => {
    for (let i = 0; i < 100 && (await read(uri)) !== text; i++)
      await new Promise((done) => setTimeout(done, 50));
    expect(await read(uri)).toBe(text);
  };
  await written("resource://notes/docs/a.txt", "from the desktop");
  // a panel: onto its own folder
  const { surfaceId: panel } = await run(NewPanel, { uri: "resource://notes" });
  await tab.until(() => tab.model(panel)?.rows);
  await tab.act(panel, "drop", {
    files: [
      { name: "b.md", base64: base64("# B") },
      { name: "c.bin", base64: base64("c") },
    ],
    to: "resource://notes",
  });
  await written("resource://notes/b.md", "# B");
  await tab.until(() => names(tab.model(panel)?.rows).includes("c.bin"));
}, 60_000);

test("a URI no mount holds is a declared error: its code, its data, its message", async () => {
  const { run } = await explorerRuntime();
  const uri = "resource://nowhere/a.md";
  await expect(run(Reveal, { uri })).rejects.toMatchObject({
    code: "not-found",
    data: { uri },
    message: `"${uri}" is in no mount of this workspace`,
  });
  await expect(run(NewPanel, { uri })).rejects.toMatchObject({ code: "not-found" });
}, 60_000);

test("two tabs scroll the same explorer independently, each its own window (#909)", async () => {
  const { app, run, tab } = await explorerRuntime();
  for (let i = 0; i < 40; i++)
    await run(WriteFile, {
      uri: `resource://notes/many/f${String(i).padStart(2, "0")}.txt`,
      text: "",
    });
  const other = new Subscriber("tab-b", await app.connect());
  const { surfaceId } = await run(ShowExplorer);
  await run(Reveal, { uri: "resource://notes/many/f39.txt" });
  for (const t of [tab, other]) await t.until(() => (t.model(surfaceId)?.total ?? 0) > 40);
  // the shared explorer holds no window: every tab sees the same first rows
  expect(tab.model(surfaceId)).not.toHaveProperty("window");
  expect(tab.model(surfaceId).offset).toBe(0);

  // each tab's first scroll opens a window of its own, the other never sees it
  const own = (t: Subscriber) => t.surfaces().find((id) => connectionViewOf(id)?.of === surfaceId);
  const first = (t: Subscriber) => t.model(own(t) ?? "")?.rows?.[0]?.index;
  expect(await tab.act(surfaceId, "scroll", { start: 5, count: 3 })).toEqual({ ok: true });
  expect(await other.act(surfaceId, "scroll", { start: 20, count: 3 })).toEqual({ ok: true });
  await tab.until(() => first(tab) === 5);
  await other.until(() => first(other) === 20);
  expect(tab.surfaces().filter((id) => connectionViewOf(id))).toEqual([own(tab)]);
  expect(other.surfaces().filter((id) => connectionViewOf(id))).toEqual([own(other)]);
  expect(own(tab)).not.toBe(own(other));
  expect(tab.model(own(tab) as string).rows).toHaveLength(3);

  // a scroll of one tab moves only its window
  expect(await tab.act(own(tab) as string, "scroll", { start: 30, count: 4 })).toEqual({
    ok: true,
  });
  await tab.until(() => first(tab) === 30);
  expect(tab.model(own(tab) as string).offset).toBe(30);
  expect(first(other)).toBe(20);
  expect(tab.model(surfaceId).offset).toBe(0);

  // a change every tab shares (a folder closed) reaches each window, at its own place
  await tab.act(surfaceId, "click", { uri: "resource://notes/many", kind: "directory" });
  await other.until(() => (other.model(surfaceId)?.total ?? 99) < 40);
  await other.until(() => (other.model(own(other) as string)?.rows ?? []).length < 3);
}, 60_000);

test("a drop's failure reaches its caller as copy-to's or move-to's code, not internal", async () => {
  const { run } = await explorerRuntime();
  await expect(
    run(Drop, { from: ["resource://notes/docs"], to: "resource://notes/docs", op: "move" }),
  ).rejects.toMatchObject({
    code: "into-itself",
    data: { name: "docs" },
    message: "Cannot put docs inside itself",
  });
});
