// The explorer's navigation, as the page drives it: tree and list modes, the cursor moved by keys
// (the runtime holds the whole tree), Space and Shift to select, the breadcrumb with each level's
// folders beside it; File Properties shows the file of the view in front.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;
const N = "resource://notes";

async function setup(R: string) {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", R, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", R, "create", {
    id: R,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  for (const f of ["a/one.md", "a/two.md", "a/deep/x.txt", "b/three.md", "c/four.md", "top.md"])
    await run(WriteFile, { uri: `${N}/${f}`, text: f });
  const tab = new Subscriber("tab", h.connect(R));
  await run(ShowExplorer, {});
  await tab.until(() => tab.model("explorer")?.rows);
  const ex = () => tab.model("explorer");
  const names = () => ex().rows.map((r: Json) => r.name);
  return { h, run, tab, ex, names };
}

test("list mode: one folder, `..`, Enter goes in, Left goes up; rows carry size and date", async () => {
  const { h, tab, ex, names } = await setup("test/list");
  await tab.act("explorer", "click", { uri: `${N}/a`, kind: "directory" }); // selected in the tree
  expect(await tab.act("explorer", "mode", { mode: "list" })).toEqual({ ok: true });
  await tab.until(() => ex().mode === "list" && names()[0] === "..");
  expect(names()).toEqual(["..", "deep", "one.md", "two.md"]);
  const one = ex().rows.find((r: Json) => r.name === "one.md");
  expect(one.size).toBe("8 B"); // "a/one.md"
  expect(one.modified).not.toBe("");
  // the breadcrumb: all projects, notes, a; a's folder lists its siblings
  expect(ex().crumbs.map((c: Json) => c.label)).toEqual(["All folders", "notes", "a"]);
  expect(ex().crumbs[2].siblings.map((s: Json) => s.label)).toEqual(["a", "b", "c"]);

  // keys: Down twice lands on deep, Right enters it, Left goes back up
  await tab.act("explorer", "move", { by: 1 });
  await tab.act("explorer", "move", { by: 1 });
  await tab.until(() => ex().selected === `${N}/a/deep`);
  await tab.act("explorer", "right");
  await tab.until(() => ex().folder === `${N}/a/deep`);
  expect(names()).toEqual(["..", "x.txt"]);
  await tab.act("explorer", "left");
  await tab.until(() => ex().folder === `${N}/a`);
  // a sibling from the breadcrumb's dropdown
  await tab.act("explorer", "go", { uri: `${N}/b` });
  await tab.until(() => names().includes("three.md"));
  // up to the top: every project
  await tab.act("explorer", "go", { uri: "" });
  await tab.until(() => ex().folder === "" && names()[0] === "notes");
  h.sleep();
}, 60_000);

test("tree mode: arrows move the cursor, Shift extends, Space toggles, Left and Right fold", async () => {
  const { h, tab, ex } = await setup("test/keys");
  const sel = () => [...ex().selection].sort();
  await tab.act("explorer", "move", { by: "first" });
  await tab.until(() => ex().selected === N);
  await tab.act("explorer", "right"); // the root is open: into its first entry
  await tab.until(() => ex().selected === `${N}/a`);
  await tab.act("explorer", "right"); // a opens
  await tab.until(() => ex().rows.some((r: Json) => r.name === "one.md"));
  await tab.act("explorer", "move", { by: 2 }); // a, deep, one.md
  await tab.until(() => ex().selected === `${N}/a/one.md`);
  await tab.act("explorer", "move", { by: 1, extend: true });
  await tab.until(() => sel().length === 2);
  expect(sel()).toEqual([`${N}/a/one.md`, `${N}/a/two.md`]);
  await tab.act("explorer", "toggle"); // two.md out
  await tab.until(() => sel().length === 1);
  expect(ex().rows.find((r: Json) => r.name === "two.md")).toMatchObject({
    cursor: true,
    selected: false,
  });
  await tab.act("explorer", "left"); // a file: to its folder
  await tab.until(() => ex().selected === `${N}/a`);
  await tab.act("explorer", "left"); // an open folder: closes
  await tab.until(() => !ex().rows.some((r: Json) => r.name === "one.md"));
  // the breadcrumb follows the cursor: notes > a, a among its siblings
  expect(ex().crumbs.map((c: Json) => c.label)).toEqual(["notes", "a"]);
  // Ctrl+A: every row but the storage itself
  await tab.act("explorer", "select");
  await tab.until(() => ex().selection.length === ex().total - 1);
  h.sleep();
}, 60_000);

test("File Properties shows the file of the view in front, the selection when the explorer is", async () => {
  const { h, run, tab } = await setup("test/active");
  const { surfaceId } = await run(OpenResource, { uri: `${N}/top.md` });
  await tab.act("explorer", "click", { uri: `${N}/b`, kind: "directory" });
  await run({ id: "system.explorer/properties" }, {});
  const props = () => tab.model("properties");
  await tab.until(() => props()?.uri === `${N}/b`);
  await tab.act("workbench", "activate", { id: surfaceId }); // the editor's tab in front
  await tab.until(() => props().uri === `${N}/top.md`);
  await tab.act("workbench", "activate", { id: "properties" }); // Properties itself: no change
  await tab.act("workbench", "activate", { id: "explorer" });
  await tab.until(() => props().uri === `${N}/b`);
  h.sleep();
}, 60_000);

test("sorts by name or last change; follows the file of the editor in front, when told to", async () => {
  const { h, run, tab, ex } = await setup("test/sort");
  const files = () => ex().rows.filter((r: Json) => r.kind === "file");
  await run(WriteFile, { uri: `${N}/zebra.md`, text: "z" });
  await tab.until(() => files().length === 2);
  const names = () => files().map((r: Json) => r.name);
  expect(names()).toEqual(["top.md", "zebra.md"]);
  await tab.act("explorer", "sort", { by: "name", desc: true });
  await tab.until(() => names()[0] === "zebra.md");
  await new Promise((r) => setTimeout(r, 5));
  await run(WriteFile, { uri: `${N}/top.md`, text: "changed last" });
  await tab.act("explorer", "sort", { by: "modified", desc: true });
  await tab.until(() => names()[0] === "top.md");
  await tab.act("explorer", "sort", { by: "modified", desc: false });
  await tab.until(() => names()[0] === "zebra.md");

  // not following: the editor in front changes nothing in the explorer
  const editor = async (uri: string) => {
    const { surfaceId } = await run(OpenResource, { uri, reveal: false });
    await tab.act("workbench", "activate", { id: surfaceId });
    return surfaceId;
  };
  await editor(`${N}/a/deep/x.txt`);
  await tab.act("explorer", "click", { uri: `${N}/b`, kind: "directory" });
  await tab.until(() => ex().selected === `${N}/b`);
  await tab.act("workbench", "activate", { id: "explorer" });
  await editor(`${N}/top.md`);
  expect(ex().selected).toBe(`${N}/b`);
  // from the click on, it goes where the editor is, folders opened
  await tab.act("explorer", "follow", { on: true });
  await tab.until(() => ex().follow === true && ex().selected === `${N}/top.md`);
  await editor(`${N}/a/deep/x.txt`);
  await tab.until(() => ex().selected === `${N}/a/deep/x.txt`);
  await tab.until(() => ex().rows.some((r: Json) => r.uri === `${N}/a/deep/x.txt`));
  // a read-only rendition of a file: its file, not the view's own address
  const { surfaceId } = await run(OpenResource, { uri: `resource+html://notes/top.md` });
  await tab.act("explorer", "click", { uri: `${N}/b`, kind: "directory" });
  await tab.until(() => ex().selected === `${N}/b`);
  await tab.act("workbench", "activate", { id: surfaceId });
  await tab.until(() => ex().selected === `${N}/top.md`);
  h.sleep();
}, 60_000);
