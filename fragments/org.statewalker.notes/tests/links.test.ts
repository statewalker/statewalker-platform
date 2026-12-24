// What links to what (src/links.ts), on the test application with the build fragment, whose chain
// keeps the index: the links to a note and those in it, those of files a member may not read left
// out; its name without a link; and links that follow a renamed file, a moved note and a moved
// folder, in the notes the mover may write.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import markdownRuntime from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import files from "@statewalker/system.files";
import {
  EditMount,
  Mount,
  Move,
  MoveTo,
  ReadFile,
  Rename,
  WriteFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ListLinks, ListMentions, ShowLinks } from "../src/api.js";

const notes = await fragmentPackage(new URL("..", import.meta.url));
// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const at = (path: string) => `resource://notes/${path}`;

async function vault(texts: Record<string, string>) {
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(files, filesServer),
      withServer(markdownRuntime, markdownServer),
      withServer(buildRuntime, buildServer),
      notes,
    ],
    { owner: "alice" },
  );
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  for (const [path, text] of Object.entries(texts)) await run(WriteFile, { uri: at(path), text });
  const text = async (path: string) => (await run(ReadFile, { uri: at(path) })).text;
  return { app, run, text };
}

test("the links to a note, those in it, and its name without a link", async () => {
  const { app, run } = await vault({
    "Lamp.md": "# Lamp\n\nSee [one](a/one.md), [gone](gone.md), [web](https://a.b) and [[two]].\n",
    "a/one.md": "# One\n\n- the [lamp](../Lamp.md#x) is lit\n- no Lamp, lamps or `lamp`\n",
    "a/two.md": "[[lamp|the light]]\n",
    "secret/q.md": "[x](../Lamp.md) and lamp\n",
  });
  const links = await run(ListLinks, { uri: at("Lamp.md") });
  expect(links.backlinks).toEqual([
    { uri: at("a/one.md"), line: 3, text: "- the [lamp](../Lamp.md#x) is lit" },
    { uri: at("a/two.md"), line: 1, text: "[[lamp|the light]]" },
    { uri: at("secret/q.md"), line: 1, text: "[x](../Lamp.md) and lamp" },
  ]);
  expect(links.links.map((l: Json) => [l.href, l.uri, l.exists])).toEqual([
    ["a/one.md", at("a/one.md"), true],
    ["gone.md", at("gone.md"), false],
    ["https://a.b", undefined, false],
    ["two", at("a/two.md"), true],
  ]);
  const { mentions, more } = await run(ListMentions, { uri: at("Lamp.md") });
  expect(mentions.map((m: Json) => [m.uri, m.line])).toEqual([
    [at("a/one.md"), 4],
    [at("secret/q.md"), 1],
  ]);
  expect(more).toBe(false);

  // a member who may not read a note hears nothing of it
  await app.call("share", "bob", "read");
  await app.call("setRules", [{ path: at("secret"), mode: "hidden", user: "bob" }]);
  const his = (await app.runAs("bob", ListLinks, { uri: at("Lamp.md") })) as Json;
  expect(his.backlinks.map((b: Json) => b.uri)).toEqual([at("a/one.md"), at("a/two.md")]);
  const said = (await app.runAs("bob", ListMentions, { uri: at("Lamp.md") })) as Json;
  expect(said.mentions.map((m: Json) => m.uri)).toEqual([at("a/one.md")]);
}, 60_000);

test("the Links panel is told when links change", async () => {
  const { app, run } = await vault({ "a.md": "[b](b.md)\n", "b.md": "x\n" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowLinks);
  await tab.until(() => tab.model(surfaceId)?.rev);
  await run(ListLinks, { uri: at("b.md") });
  await run(WriteFile, { uri: at("c.md"), text: "[b](b.md)\n" });
  const { rev } = tab.model(surfaceId);
  await run(WriteFile, { uri: at("d.md"), text: "[b](b.md)\n" });
  await tab.until(() => tab.model(surfaceId).rev > rev);
  expect((await run(ListLinks, { uri: at("b.md") })).backlinks).toHaveLength(3);
}, 60_000);

test("links follow a renamed note, a moved note and a moved folder", async () => {
  const { run, text } = await vault({
    "Lamp.md": "[one](a/one.md) [[two]]\n",
    "a/one.md": "\uFEFF[l](../Lamp.md#x)\r\n[t](two.md)\r\n",
    "a/two.md": "[[Lamp]]\n",
  });
  await run(Rename, { uri: at("Lamp.md"), name: "Old lamp.md" });
  expect(await text("a/one.md")).toContain("[l](../Old%20lamp.md#x)\r\n[t](two.md)\r\n");
  expect(await text("a/two.md")).toBe("[[Old lamp]]\n");
  await run(MoveTo, { from: [at("a/one.md")], to: at("") });
  expect(await text("one.md")).toContain("[l](Old%20lamp.md#x)\r\n[t](a/two.md)\r\n");
  expect(await text("Old lamp.md")).toBe("[one](one.md) [[two]]\n");
  await run(Move, { from: at("a"), to: at("b") });
  expect(await text("one.md")).toContain("[t](b/two.md)");
  // told to leave them, it does
  await run(SetSetting, { key: "org.statewalker.notes/update-links", value: false });
  await run(Rename, { uri: at("one.md"), name: "1.md" });
  expect(await text("Old lamp.md")).toBe("[one](one.md) [[two]]\n");
}, 60_000);

test("a note the mover may not write keeps its link", async () => {
  const { app, text } = await vault({
    "Lamp.md": "x\n",
    "a.md": "[l](Lamp.md)\n",
    "b.md": "[l](Lamp.md)\n",
  });
  await app.call("share", "bob", "editor");
  await app.call("setRules", [{ path: at("a.md"), mode: "read", user: "bob" }]);
  await app.runAs("bob", Rename, { uri: at("Lamp.md"), name: "L.md" });
  expect(await text("a.md")).toBe("[l](Lamp.md)\n");
  expect(await text("b.md")).toBe("[l](L.md)\n");
}, 60_000);

test("what another program wrote in a note since it was read stays", async () => {
  const { run } = await vault({});
  const folder = await mkdtemp(join(tmpdir(), "links-"));
  try {
    await writeFile(join(folder, "Lamp.md"), "x\n");
    await writeFile(join(folder, "a.md"), "[l](Lamp.md)\n");
    await run(Mount, { name: "disk", backend: "node", root: folder });
    const uri = "resource://disk/Lamp.md";
    expect((await run(ListLinks, { uri })).backlinks).toHaveLength(1);
    await writeFile(join(folder, "a.md"), "[l](Lamp.md)\n\nAn hour of work.\n");
    await run(Rename, { uri, name: "L.md" });
    expect(await readFile(join(folder, "a.md"), "utf8")).toBe("[l](L.md)\n\nAn hour of work.\n");
  } finally {
    await rm(folder, { recursive: true });
  }
}, 60_000);

test("a note moved alone keeps its words, and its links to what the chain leaves out", async () => {
  const words = "Fact[^1], E[X](t).\n\n[^1]: Smith, 2020, p. 4\n[Ada]: hello there\n";
  const { run, text } = await vault({ "a/n.md": `${words}[c](.dot/c.md)\n`, "a/.dot/c.md": "c\n" });
  await run(MoveTo, { from: [at("a/n.md")], to: at("") });
  expect(await text("n.md")).toBe(`${words}[c](a/.dot/c.md)\n`);
}, 60_000);

test("files of one name moved onto one another: the last one's links are followed", async () => {
  const { run, text } = await vault({
    "x/README.md": "[p](p.md)\n",
    "x/p.md": "xp\n",
    "y/README.md": "[p](p.md)\n",
    "y/p.md": "yp\n",
    "c/z.md": "z\n",
    "h.md": "[x](x/README.md) [y](y/README.md)\n",
  });
  const from = [at("x/README.md"), at("y/README.md")];
  await run(MoveTo, { from, to: at("c"), onClash: "replace" });
  expect(await text("c/README.md")).toBe("[p](../y/p.md)\n");
  expect(await text("h.md")).toBe("[x](x/README.md) [y](c/README.md)\n");
}, 60_000);

test("the links of a project mounted elsewhere than under its name", async () => {
  const { run } = await vault({ "Lamp.md": "x\n", "a.md": "[l](Lamp.md)\n" });
  await run(EditMount, { name: "notes", mountPoint: "docs/work" });
  const there = (path: string) => `resource://docs/work/${path}`;
  const { backlinks } = await run(ListLinks, { uri: there("Lamp.md") });
  expect(backlinks.map((b: Json) => b.uri)).toEqual([there("a.md")]);
  await run(Rename, { uri: there("Lamp.md"), name: "L.md" });
  expect((await run(ReadFile, { uri: there("a.md") })).text).toBe("[l](L.md)\n");
}, 60_000);

test("a rename is told to the one who made it alone, and a [[name]] keeps its hidden file", async () => {
  const { app, text } = await vault({
    "Lamp.md": "x\n",
    "x/Lamp.md": "x\n",
    "a.md": "[[Lamp]] [l](x/Lamp.md)\n",
  });
  await app.call("share", "bob", "editor");
  await app.call("setRules", [{ path: at("Lamp.md"), mode: "hidden", user: "bob" }]);
  const pages = {
    alice: new Subscriber("a", await app.connect("alice")),
    bob: new Subscriber("b", await app.connect("bob")),
  };
  await app.runAs("bob", Rename, { uri: at("x/Lamp.md"), name: "Old.md" });
  expect(await text("a.md")).toBe("[[Lamp]] [l](x/Old.md)\n");
  const told = (page: Subscriber) =>
    ["alice", "bob"].some((user) =>
      JSON.stringify(page.model(dialogsView(user)) ?? "").includes("links were updated: 1"),
    );
  await pages.bob.until(() => told(pages.bob));
  expect(told(pages.alice)).toBe(false);
}, 60_000);

test("a member who has one folder of a project has its links", async () => {
  const { app, text } = await vault({
    "sub/s.md": "[t](t.md)\n",
    "sub/t.md": "t\n",
    "top.md": "[t](sub/t.md)\n",
  });
  await app.call("share", "eve", "editor");
  await app.call("setRules", [
    { path: "resource://notes", mode: "hidden", user: "eve" },
    { path: at("sub"), mode: "write", user: "eve" },
  ]);
  const { backlinks } = (await app.runAs("eve", ListLinks, { uri: at("sub/t.md") })) as Json;
  expect(backlinks.map((b: Json) => b.uri)).toEqual([at("sub/s.md")]);
  await app.runAs("eve", Rename, { uri: at("sub/t.md"), name: "u.md" });
  expect(await text("sub/s.md")).toBe("[t](u.md)\n");
  expect(await text("top.md")).toBe("[t](sub/t.md)\n");
}, 60_000);

test("notes full of links: the answer has a bound, and a rename still changes them all", async () => {
  const many = Array.from({ length: 700 }, (_, i) => `[a${i}](f${i}.md) [l](Lamp.md)`).join("\n");
  const { run, text } = await vault({
    "Lamp.md": many,
    "a.md": `${many}\n[z](z.md)\n`,
    "z.md": "z",
  });
  const answer = await run(ListLinks, { uri: at("Lamp.md") });
  expect([answer.backlinks.length, answer.links.length, answer.more]).toEqual([200, 200, true]);
  await run(Rename, { uri: at("z.md"), name: "y.md" });
  expect(await text("a.md")).toBe(`${many}\n[z](y.md)\n`);
}, 60_000);

test("without the build fragment there is no index, and files move all the same", async () => {
  const app = await testApplication([l10n, workbench, withServer(files, filesServer), notes], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri: at("a.md"), text: "x" });
  await expect(run(ListLinks, { uri: at("a.md") })).rejects.toMatchObject({ code: "no-index" });
  expect(await run(Rename, { uri: at("a.md"), name: "b.md" })).toEqual({ uri: at("b.md") });
}, 60_000);
