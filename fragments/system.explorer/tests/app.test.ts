// The explorer on its own test application (statewalker-platform#338): the fragment and what it
// requires (system.files' ProjectFiles and FileContent, system.workbench's Settings and Workbench,
// system.l10n's L10n; the runtime's Views). Tested through its commands, signed in through the
// edge: the tree shows the mounts and reveals a file, a file's properties, a file panel on a
// folder, a drop that copies, and a stranger refused.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import {
  type AnyFragment,
  command,
  commandToken,
  defineFragment,
  provide,
  withServer,
} from "@statewalker/core.sdk";
import { connectionViewOf } from "@statewalker/core.sdk/views";
import filesRuntime from "@statewalker/system.files";
import {
  CopyPath,
  CopyTo,
  Cut,
  Delete,
  FileInfoChanged,
  FileStatus,
  ListFiles,
  OpenResource,
  ReadFile,
  Rename,
  Upload,
  WriteFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import {
  dialogsView,
  SetSetting,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  Drop,
  FileInfo,
  FilesRefreshed,
  NewPanel,
  Properties,
  Reveal,
  ShowExplorer,
  ShowPanes,
} from "../src/api.js";
import explorer from "../src/index.js";

// system.files' halves are built apart: its runtime half and its server part, paired
const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

/** Announces that what a test fragment says about files changed. */
const Say = commandToken("test.said/say", { title: "Say" });

/** Puts another storage under the name `box`, as an edited S3 connection does. */
const Swap = commandToken("test.swap/swap", { title: "Swap" });

async function explorerRuntime(more: AnyFragment[] = []) {
  const app = await testApplication([l10n, workbench, files, explorer, ...more], {
    owner: "alice",
  });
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
    tab.model(surfaceId).selected === "resource://notes/docs/todo.txt" &&
    tab.model(surfaceId).rows?.find((r: Json) => r.uri === tab.model(surfaceId).selected);
  await tab.until(() => todo());
  expect(todo()).toMatchObject({ kind: "file", depth: 2 });
  expect(names(tab.model(surfaceId).rows)).toEqual(
    expect.arrayContaining(["notes", "docs", "plan.md", "todo.txt"]),
  );
  expect(tab.model(surfaceId).selection).toEqual(["resource://notes/docs/todo.txt"]);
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
  // Ctrl+clicks, faster than the page hears of them: each adds its file, and again takes it out
  const plan = "resource://notes/docs/plan.md";
  const todo = "resource://notes/docs/todo.txt";
  await Promise.all([plan, todo].map((uri) => tab.act(panel, "toggle", { uri })));
  await tab.until(() => tab.model(panel).status === "2 of 2 selected");
  await tab.act(panel, "toggle", { uri: plan });
  await tab.until(() => tab.model(panel).status === "1 of 2 selected");
  expect(tab.model(panel).rows.find((r: Json) => r.selected).name).toBe("todo.txt");
  // thumbnails are kept in the page by the files' versions
  await tab.act(panel, "look", { look: "thumbnails" });
  await tab.until(() => tab.model(panel).look === "thumbnails");
  expect(tab.model(panel).rows.find((r: Json) => r.name === "todo.txt").rev).toMatch(/^9-\d+/);
}, 60_000);

test("a drop of a folder and what is in it takes each once", async () => {
  const { run } = await explorerRuntime();
  const from = ["resource://notes/docs/todo.txt", "resource://notes/docs"];
  await run(WriteFile, { uri: "resource://notes/into/x.md", text: "x" });
  expect(await run(Drop, { from, to: "resource://notes/into", op: "move" })).toEqual({
    done: ["resource://notes/into/docs"],
  });
});

test("a name with # ? % is shown whole, and what its row leads to is the file", async () => {
  const { run, tab } = await explorerRuntime();
  const name = "plan #2 100%?.txt";
  await run(Upload, { uri: "resource://notes", files: [{ name, base64: btoa("two") }] });
  const { surfaceId } = await run(ShowExplorer);
  const row = () => tab.model(surfaceId)?.rows?.find((r: Json) => r.name === name);
  await tab.until(() => !!row());
  expect((await run(ReadFile, { uri: row().uri })).text).toBe("two");
  await run(Drop, { from: [row().uri], to: "resource://notes/docs", op: "move" });
  expect(names((await run(ListFiles, { uri: "resource://notes/docs" })).entries)).toContain(name);
  await tab.until(() => !row());
}, 60_000);

test("a file with # in its name opens, is saved and closes as itself, not as the file before it", async () => {
  const { run, tab } = await explorerRuntime();
  await run(WriteFile, { uri: "resource://notes/a", text: "other" });
  const files = [{ name: "a#1.txt", base64: btoa("one") }];
  const { uris } = await run(Upload, { uri: "resource://notes", files });
  const uri = uris[0] as string;
  expect(uri).toBe("resource://notes/a%231.txt");
  const { surfaceId } = await run(OpenResource, { uri });
  await tab.until(() => tab.model(surfaceId)?.text === "one");
  // a write from elsewhere reloads it
  await run(WriteFile, { uri, text: "two" });
  await tab.until(() => tab.model(surfaceId)?.text === "two");
  await tab.act(surfaceId, "save", { text: "three" });
  const text = async (at: string) => (await run(ReadFile, { uri: at })).text;
  await tab.until(() => String(tab.model(surfaceId)?.status).startsWith("Saved"));
  expect(await text("resource://notes/a")).toBe("other");
  // moved, its editor follows it; deleted, it closes
  await run(Drop, { from: [uri], to: "resource://notes/docs", op: "move" });
  const moved = "editor:resource://notes/docs/a%231.txt";
  await tab.until(() => tab.model(moved)?.text !== undefined && !tab.model(surfaceId));
  await run(Delete, { uri: "resource://notes/docs/a%231.txt", confirm: false });
  await tab.until(() => !tab.model(moved));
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

test("a URI no mount holds is a declared error: its code, its data, its message", async () => {
  const { run } = await explorerRuntime();
  const uri = "resource://nowhere/a.md";
  await expect(run(Reveal, { uri })).rejects.toMatchObject({
    code: "not-found",
    data: { uri },
    message: `"/nowhere/a.md" is in no mount of this workspace`,
  });
  await expect(run(NewPanel, { uri })).rejects.toMatchObject({ code: "not-found" });
}, 60_000);

test("Shift+click selects from the anchor, Ctrl+A the files and folders without their storage", async () => {
  const { run, tab } = await explorerRuntime();
  for (const name of ["a.md", "b.md", "c.md"])
    await run(WriteFile, { uri: `resource://notes/range/${name}`, text: "" });
  const { surfaceId } = await run(ShowExplorer);
  const at = (name: string) => `resource://notes/range/${name}`;
  await run(Reveal, { uri: at("a.md") });
  await tab.until(() => tab.model(surfaceId)?.selection?.[0] === at("a.md"));
  await tab.act(surfaceId, "move", { to: at("c.md"), extend: true });
  await tab.until(() => tab.model(surfaceId).selection.length > 1);
  expect(tab.model(surfaceId).selection).toEqual(["a.md", "b.md", "c.md"].map(at));
  await tab.act(surfaceId, "select");
  await tab.until(() => tab.model(surfaceId).selection.length > 3);
  expect(tab.model(surfaceId).selection).toContain("resource://notes/range");
  expect(tab.model(surfaceId).selection).not.toContain("resource://notes");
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

test("file info tells a file's and a folder's size, place and storage, and what is not there", async () => {
  const { run } = await explorerRuntime();
  const file = await run(FileInfo, { uri: "resource://notes/docs/todo.txt" });
  const values = (about: Json) =>
    Object.fromEntries(about.lines.map((l: Json) => [l.title, l.value]));
  expect(file).toMatchObject({ name: "todo.txt", file: true });
  expect(values(file)).toMatchObject({
    Kind: "file",
    Type: "text/plain",
    Size: "9 B",
    Location: "resource://notes/docs/todo.txt",
  });
  expect(values(file).Modified).toBeTruthy();
  const folder = await run(FileInfo, { uri: "resource://notes/docs" });
  expect(folder).toMatchObject({ name: "docs", file: false });
  expect(values(folder)).toMatchObject({ Kind: "folder", Contains: "2 items" });
  expect(values(await run(FileInfo, { uri: "resource://notes" }))).toMatchObject({
    Kind: "project",
  });
  await expect(run(FileInfo, { uri: "resource://notes/none.txt" })).rejects.toMatchObject({
    code: "not-found",
  });
}, 60_000);

test("a setting set makes the pages ask again what is known about files", async () => {
  const says = defineFragment({
    id: "test.says",
    contributes: [
      provide(FileStatus, { level: "workspace", create: () => ({ read: async () => ({}) }) }),
    ],
  });
  const { run, tab } = await explorerRuntime([says]);
  const { surfaceId } = await run(ShowExplorer);
  await tab.until(() => !!tab.model(surfaceId)?.info);
  const before = tab.model(surfaceId).info;
  await run(SetSetting, { key: "system.explorer/folders-first", value: false });
  await tab.until(() => tab.model(surfaceId).info !== before);
}, 60_000);

test("a context menu's command brings the view it shows to the front, on its page alone", async () => {
  const { run, tab } = await explorerRuntime();
  await run(ShowWorkbench);
  const { surfaceId } = await run(ShowExplorer);
  await tab.until(() => names(tab.model(surfaceId)?.rows).includes("notes"));
  const uri = "resource://notes/docs/todo.txt";
  await tab.act(surfaceId, "run", { command: Properties.id, uri, page: "p1" });
  const own = dialogsView("alice");
  await tab.until(() => tab.model(own)?.focus?.id === "properties");
  expect(tab.model(own).focus).toMatchObject({ page: "p1" });
  // not on every page
  expect(tab.model(WORKBENCH_VIEW).focus).toBeFalsy();
}, 60_000);

test("what other fragments say changes `info`, without listing the panel's folder again", async () => {
  const said = defineFragment({
    id: "test.said",
    contributes: [
      provide(FileStatus, { level: "workspace", create: () => ({ read: async () => ({}) }) }),
      command(Say, async (ctx) => {
        ctx.workspace.publish(FileInfoChanged, { uris: [] });
        return {};
      }),
    ],
  });
  const quiet = await explorerRuntime();
  const { surfaceId: none } = await quiet.run(NewPanel, { uri: "resource://notes/docs" });
  await quiet.tab.until(() => names(quiet.tab.model(none)?.rows).length === 2);
  expect(quiet.tab.model(none).info).toBe("");

  const { run, tab } = await explorerRuntime([said]);
  const { surfaceId } = await run(NewPanel, { uri: "resource://notes/docs" });
  await tab.until(() => tab.model(surfaceId)?.info);
  const before = tab.model(surfaceId).info;
  await run(Say);
  await tab.until(() => tab.model(surfaceId).info !== before);
  const [listed, spoken] = tab.model(surfaceId).info.split(".");
  expect(listed).toBe(before.split(".")[0]);
  expect(Number(spoken)).toBe(Number(before.split(".")[1]) + 1);
  // a file added is still seen
  await run(WriteFile, { uri: "resource://notes/docs/new.txt", text: "n" });
  await tab.until(() => names(tab.model(surfaceId).rows).includes("new.txt"));
}, 60_000);

test("a panel lists the storage that replaced its own under the same name", async () => {
  const swap = defineFragment({
    id: "test.swap",
    contributes: [
      command(Swap, async (ctx, args) => {
        const root = String(args.root);
        await ctx.runtime.removeMount("box").catch(() => {});
        await ctx.runtime.addMount({ name: "box", files: { backend: "sqlite", root } });
        ctx.workspace.publish(FilesRefreshed, {});
        return {};
      }),
    ],
  });
  const { run, tab } = await explorerRuntime([swap]);
  await run(Swap, { root: "two" });
  await run(WriteFile, { uri: "resource://box/new.txt", text: "2" });
  await run(Swap, { root: "one" });
  await run(WriteFile, { uri: "resource://box/old.txt", text: "1" });
  const { surfaceId } = await run(NewPanel, { uri: "resource://box" });
  await tab.until(() => names(tab.model(surfaceId)?.rows).includes("old.txt"));
  await run(Swap, { root: "two" });
  await tab.until(() => names(tab.model(surfaceId).rows).includes("new.txt"));
  expect(names(tab.model(surfaceId).rows)).toEqual(["new.txt"]);
}, 60_000);

test("two file panes, in which each connection has its own folders and selection", async () => {
  const { app, run, tab } = await explorerRuntime();
  const phone = new Subscriber("phone", await app.connect());
  expect(await run(ShowPanes, { start: "resource://notes/docs" })).toEqual({
    surfaceId: "pane-1",
  });
  const own = (of: Subscriber, pane: string) =>
    of.surfaces().find((id: string) => connectionViewOf(id)?.of === pane) as string;
  const opened = async (of: Subscriber, pane: string, kept = {}) => {
    await of.until(() => of.model(pane)?.folder !== undefined);
    await of.act(pane, "own", kept);
    await of.until(() => own(of, pane) && of.model(own(of, pane))?.rows);
    return own(of, pane);
  };
  const left = await opened(tab, "pane-1");
  const right = await opened(tab, "pane-2");
  // the phone comes back to what its page kept
  const phones = await opened(phone, "pane-1", {
    folder: "resource://notes",
    sort: { by: "size", desc: true },
  });
  expect(names(tab.model(left).rows).sort()).toEqual(["plan.md", "todo.txt"]);
  await phone.until(() => phone.model(phones).sort?.by === "size");
  expect(phone.model(phones).folder).toBe("resource://notes");
  await phone.act(phones, "navigate", { uri: "resource://notes/data" }).catch(() => undefined);
  expect(tab.model(left).folder).toBe("resource://notes/docs");

  // the files commands act on the pane worked in; its own button copies to the opposite folder
  const todo = "resource://notes/docs/todo.txt";
  await tab.act(left, "select", { uris: [todo] });
  await tab.act(left, "use");
  const { surfaceId: properties } = await run(Properties);
  await tab.until(() => tab.model(properties)?.title === "todo.txt");
  await tab.act(left, "run", {
    command: CopyTo.id,
    args: { from: [todo], to: tab.model(right).folder },
  });
  await tab.until(() => names(tab.model(right).rows).includes("todo.txt"));

  // shown again, it is the same pair; a folder that moved is followed
  await run(ShowPanes);
  expect(tab.model(left).folder).toBe("resource://notes/docs");
  await run(Rename, { uri: "resource://notes/docs", name: "papers" });
  await tab.until(() => tab.model(left).folder === "resource://notes/papers");
}, 60_000);

test("each member has their own explorer: what one selects or opens is not the other's", async () => {
  const { app, run, tab } = await explorerRuntime();
  await app.call("share", "bob", "write");
  const bobs = new Subscriber("bob-tab", await app.connect("bob"));
  const [mine, his] = [await run(ShowExplorer), await app.runAs("bob", ShowExplorer)] as Json[];
  expect([mine?.surfaceId, his?.surfaceId]).toEqual(["explorer", "explorer:bob"]);
  await tab.until(() => tab.model("explorer")?.rows);
  await bobs.until(() => bobs.model("explorer:bob")?.rows);
  expect(bobs.surfaces()).not.toContain("explorer");
  expect(tab.surfaces()).not.toContain("explorer:bob");

  const plan = "resource://notes/docs/plan.md";
  const todo = "resource://notes/docs/todo.txt";
  await run(Reveal, { uri: plan });
  await app.runAs("bob", Reveal, { uri: todo });
  await bobs.act("explorer:bob", "click", { uri: "resource://notes/docs", kind: "directory" });
  await bobs.until(() => !names(bobs.model("explorer:bob").rows).includes("todo.txt"));
  await tab.until(() => tab.model("explorer").selection?.[0] === plan);
  expect(names(tab.model("explorer").rows)).toContain("todo.txt");
  // the files commands act on the caller's own selection
  await app.runAs("bob", Reveal, { uri: todo });
  expect(await run(CopyPath)).toEqual({ uri: plan });
  expect(await app.runAs("bob", CopyPath)).toEqual({ uri: todo });
  // File Properties shows each their own; a deleted file leaves both
  const [props, his2] = [await run(Properties), await app.runAs("bob", Properties)] as Json[];
  await tab.until(() => tab.model(props?.surfaceId)?.uri === plan);
  await bobs.until(() => bobs.model(his2?.surfaceId)?.uri === todo);
  await run(Delete, { uri: todo, confirm: false });
  await bobs.until(() => !bobs.model("explorer:bob").selection?.length);
  expect(tab.model("explorer").selection).toEqual([plan]);
}, 60_000);

test("a member who only reads opens folders and files, and is told what they may not do", async () => {
  const { app } = await explorerRuntime();
  await app.call("share", "carol", "read");
  const carols = new Subscriber("carol-tab", await app.connect("carol"));
  const { surfaceId } = (await app.runAs("carol", ShowExplorer)) as Json;
  const rows = () => names(carols.model(surfaceId)?.rows);
  await carols.until(() => rows().includes("docs"));
  const act = (name: string, context: object) => carols.act(surfaceId, name, context);
  await act("click", { uri: "resource://notes/docs", kind: "directory" });
  await carols.until(() => rows().includes("plan.md"));
  await act("scroll", { start: 0, count: 20 });
  await act("click", { uri: "resource://notes/docs/plan.md", kind: "file" });
  await carols.until(() => carols.model("editor:resource://notes/docs/plan.md")?.text);
  const { surfaceId: panel } = (await app.runAs("carol", NewPanel)) as Json;
  await carols.until(() => names(carols.model(panel)?.rows).length);
  await carols.act(panel, "open", { uri: "resource://notes/docs", kind: "directory" });
  await carols.until(() => names(carols.model(panel).rows).includes("todo.txt"));

  await act("run", { command: Delete.id, uri: "resource://notes/docs/plan.md" });
  const told = () =>
    carols
      .surfaces()
      .flatMap((id) => carols.model(id)?.notifications ?? [])
      .map((n: Json) => n.message);
  await carols.until(() => told().length > 0);
  expect(told().join()).toMatch(/may not run/);
  await expect(app.runAs("carol", Delete, { uri: "resource://notes/docs" })).rejects.toThrow();
}, 60_000);

test("the menu of one of several entries marked takes them all, of another one that one", async () => {
  const { run, tab } = await explorerRuntime();
  await run(ShowWorkbench);
  const { surfaceId } = await run(ShowExplorer);
  await tab.until(() => names(tab.model(surfaceId)?.rows).includes("notes"));
  const plan = "resource://notes/docs/plan.md";
  const todo = "resource://notes/docs/todo.txt";
  await tab.act(surfaceId, "click", { uri: todo, kind: "file" });
  await tab.act(surfaceId, "select", { uris: [plan, todo] });
  await tab.act(surfaceId, "run", { command: Cut.id, uri: plan });
  const told = () =>
    (tab.model(dialogsView("alice"))?.notifications ?? []).map((n: Json) => n.message).join();
  await tab.until(() => told().includes("Cut 2 items"));
  await tab.act(surfaceId, "run", { command: Cut.id, uri: "resource://notes/docs" });
  await tab.until(() => told().includes("Cut docs"));
}, 60_000);

test("the mark of the file in front goes with the front, one on another entry stays", async () => {
  const { run, tab } = await explorerRuntime();
  await run(ShowWorkbench);
  const { surfaceId } = await run(ShowExplorer);
  await tab.until(() => names(tab.model(surfaceId)?.rows).includes("notes"));
  const plan = "resource://notes/docs/plan.md";
  const todo = "resource://notes/docs/todo.txt";
  const selection = () => tab.model(surfaceId).selection;
  const front = (uri: string) => tab.act(WORKBENCH_VIEW, "activate", { id: `editor:${uri}` });
  await tab.act(surfaceId, "click", { uri: todo, kind: "file" });
  await tab.until(() => tab.model(`editor:${todo}`));
  await front(todo);
  await tab.act(surfaceId, "click", { uri: plan, kind: "file" });
  await tab.until(() => tab.model(`editor:${plan}`));
  await front(plan);
  await front(todo);
  await tab.until(() => selection().join() === todo);
  await tab.act(surfaceId, "click", { uri: "resource://notes/docs", kind: "directory" });
  await front(plan);
  await new Promise((done) => setTimeout(done, 200));
  expect(selection()).toEqual(["resource://notes/docs"]);
}, 60_000);

// A click opens a file, whose tab comes to the front later: by then the keys may have put the
// cursor on the file that was in front (statewalker/statewalker-platform#1083).
test("a cursor moved by the keys stays when the file clicked before comes to the front", async () => {
  const { run, tab } = await explorerRuntime();
  await run(ShowWorkbench);
  const { surfaceId } = await run(ShowExplorer);
  await tab.until(() => names(tab.model(surfaceId)?.rows).includes("notes"));
  const plan = "resource://notes/docs/plan.md";
  const todo = "resource://notes/docs/todo.txt";
  const selection = () => tab.model(surfaceId).selection;
  const front = (uri: string) => tab.act(WORKBENCH_VIEW, "activate", { id: `editor:${uri}` });
  await tab.act(surfaceId, "click", { uri: "resource://notes/docs", kind: "directory" });
  await tab.until(() => names(tab.model(surfaceId).rows).includes("todo.txt"));
  await tab.act(surfaceId, "click", { uri: todo, kind: "file" });
  await tab.until(() => tab.model(`editor:${todo}`));
  await front(todo);
  await tab.act(surfaceId, "click", { uri: plan, kind: "file" });
  await tab.until(() => tab.model(`editor:${plan}`));
  await tab.act(surfaceId, "move", { by: 1 });
  await tab.until(() => selection().join() === todo);
  await front(plan);
  await new Promise((done) => setTimeout(done, 200));
  expect(selection()).toEqual([todo]);
  // a file clicked is the mark of the front again
  await tab.act(surfaceId, "click", { uri: todo, kind: "file" });
  await front(todo);
  await front(plan);
  await tab.until(() => selection().join() === plan);
}, 60_000);

test("a file's properties say the same in the tab and over the files; a .zip opens in nothing (statewalker-platform#1171)", async () => {
  const { run, tab } = await explorerRuntime();
  const told = async (uri: string) => {
    const { surfaceId } = await run(Properties, { uri });
    await tab.until(() =>
      tab.model(surfaceId)?.lines?.some(({ text }: Json) => text === `Location: ${uri}`),
    );
    const { lines } = tab.model(surfaceId) as Json;
    const over = ((await run(FileInfo, { uri })) as Json).lines.map(
      ({ title, value }: Json) => `${title}: ${value}`,
    );
    return { tab: lines.map((line: Json) => line.text) as string[], over };
  };
  const words = (lines: string[]) => lines.map((line) => line.split(":")[0]).sort();

  const text = await told("resource://notes/docs/todo.txt");
  expect(words(text.tab)).toEqual(words(text.over));
  for (const at of [text.tab, text.over])
    expect(at).toEqual(
      expect.arrayContaining([
        "Location: resource://notes/docs/todo.txt",
        "Type: text/plain",
        "Opens in: Text Editor",
      ]),
    );

  await run(WriteFile, { uri: "resource://notes/docs/photos.zip", base64: "UEsDBAoAAAAAAA==" });
  const zip = await told("resource://notes/docs/photos.zip");
  // (a model arrives key by key)
  await tab.until(() => !tab.model("properties")?.editors.length);
  for (const at of [zip.tab, zip.over])
    expect(at).toEqual(expect.arrayContaining(["Type: ZIP archive", "Opens in: nothing here"]));
}, 60_000);
