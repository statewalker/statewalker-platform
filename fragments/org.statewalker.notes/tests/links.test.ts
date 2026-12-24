// What links to what (src/links.ts), on the test application with the build fragment, whose chain
// keeps the index: the links to a note and those in it, those of files a member may not read left
// out; its name without a link; and links that follow a renamed file, a moved note and a moved
// folder, in the notes the mover may write.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import markdownRuntime from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import files from "@statewalker/system.files";
import { Move, MoveTo, ReadFile, Rename, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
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

test("without the build fragment there is no index, and files move all the same", async () => {
  const app = await testApplication([l10n, workbench, withServer(files, filesServer), notes], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri: at("a.md"), text: "x" });
  await expect(run(ListLinks, { uri: at("a.md") })).rejects.toMatchObject({ code: "no-index" });
  expect(await run(Rename, { uri: at("a.md"), name: "b.md" })).toEqual({ uri: at("b.md") });
}, 60_000);
