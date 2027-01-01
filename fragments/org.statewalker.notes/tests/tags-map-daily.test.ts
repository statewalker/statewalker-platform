// The tags of the notes (src/tags.ts), the map of links (src/map.ts) and the daily note
// (src/daily.ts), on the test application with the build fragment, whose chain keeps the index.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import markdownRuntime from "@statewalker/fragment.markdown";
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import files from "@statewalker/system.files";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { DailyNote, ID, ListTagged, ListTags, MapLinks } from "../src/api.js";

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

test("the tags of a project, the wider ones with those under them, and their notes", async () => {
  const { run } = await vault({
    "a.md":
      "---\ntags: [work, roof/slate]\n---\n# A\n\nOne #Roof and #roof\n\n## B\n\n#roof/tile\n",
    "b.md": "#roof/slate `#code`\n",
    "c.txt": "#nothing\n",
  });
  const { tags, more } = await run(ListTags, { uri: at("b.md") });
  expect(tags).toEqual([
    { tag: "roof", notes: 2 },
    { tag: "roof/slate", notes: 2 },
    { tag: "roof/tile", notes: 1 },
    { tag: "work", notes: 1 },
  ]);
  expect(more).toBe(false);
  // the tag itself, as it is written; once a line
  expect((await run(ListTagged, { uri: at(""), tag: "#ROOF" })).places).toEqual([
    { uri: at("a.md"), line: 6, text: "One #Roof and #roof" },
  ]);
  expect((await run(ListTagged, { uri: at("a.md"), tag: "roof/slate" })).places).toEqual([
    { uri: at("a.md"), line: 2, text: "tags: [work, roof/slate]" },
    { uri: at("b.md"), line: 1, text: "#roof/slate `#code`" },
  ]);
  // it follows the files
  await run(WriteFile, { uri: at("b.md"), text: "#new\n" });
  expect((await run(ListTags, { uri: at("a.md") })).tags.map((t: Json) => t.tag)).toEqual([
    "new",
    "roof",
    "roof/slate",
    "roof/tile",
    "work",
  ]);
});

test("the map holds the notes two links away, whichever way they go", async () => {
  const { run } = await vault({
    "a.md": "[b](b.md) [gone](gone.md) ![p](p.png) [self](a.md) [web](https://a.b)\n",
    "b.md": "[[c]] and [[a]]\n",
    "c.md": "[d](d.md)\n",
    "d.md": "end\n",
    "e.md": "[a](a.md) [b](b.md)\n",
    "f.md": "alone\n",
    "p.png": "x",
  });
  const map = await run(MapLinks, { uri: at("a.md") });
  expect(map.notes).toEqual([
    { uri: at("a.md"), steps: 0 },
    { uri: at("b.md"), steps: 1 },
    { uri: at("e.md"), steps: 1 },
    { uri: at("c.md"), steps: 2 },
  ]);
  const links = map.links.map((l: Json) => `${l.from} ${l.to}`).sort();
  expect(links).toEqual(["0 1", "0 2", "1 2", "1 3"]);
  expect(map.more).toBe(false);
  expect(await run(MapLinks, { uri: at("f.md") })).toEqual({
    notes: [{ uri: at("f.md"), steps: 0 }],
    links: [],
    more: false,
  });
});

test("a map of many notes has a bound", async () => {
  const names = Array.from({ length: 80 }, (_, i) => `n${i}.md`);
  const { run } = await vault({
    "hub.md": names.map((n) => `[x](${n})`).join("\n"),
    ...Object.fromEntries(names.map((n) => [n, "x\n"])),
  });
  const { notes, more } = await run(MapLinks, { uri: at("hub.md") });
  expect([notes.length, more]).toEqual([60, true]);
});

test("a member finds no tag and no note of what they may not read", async () => {
  const { app, run } = await vault({
    "a.md": "[s](secret/s.md) #open\n",
    "secret/s.md": "[b](../b.md) #hidden\n",
    "b.md": "#open\n",
  });
  await app.call("share", "bob", "editor");
  await app.call("setRules", [{ path: at("secret"), mode: "hidden", user: "bob" }]);
  const his = app.runAs.bind(app, "bob") as unknown as typeof run;
  expect((await run(ListTags, { uri: at("a.md") })).tags).toHaveLength(2);
  expect((await his(ListTags, { uri: at("a.md") })).tags).toEqual([{ tag: "open", notes: 2 }]);
  expect((await his(ListTagged, { uri: at("a.md"), tag: "hidden" })).places).toEqual([]);
  expect((await run(MapLinks, { uri: at("a.md") })).notes).toHaveLength(3);
  expect((await his(MapLinks, { uri: at("a.md") })).notes).toHaveLength(1);
});

test("the daily note is made once, from its template, in its folder", async () => {
  const { run, text } = await vault({ "t/day.md": "# {{date}}\n\n- [ ] {{ title }}\n" });
  const day = { date: "2026-12-25" };
  expect(await run(DailyNote, day)).toMatchObject({
    uri: at("Daily/2026-12-25.md"),
    created: true,
    // its editor: the page gives it the keys
    surfaceId: expect.stringContaining("2026-12-25.md"),
  });
  expect(await text("Daily/2026-12-25.md")).toBe("# 2026-12-25\n\n");
  await run(WriteFile, { uri: at("Daily/2026-12-25.md"), text: "mine\n" });
  expect((await run(DailyNote, day)).created).toBe(false);
  expect(await text("Daily/2026-12-25.md")).toBe("mine\n");

  await run(SetSetting, { key: `${ID}/daily-folder`, value: "Log book/days/" });
  await run(SetSetting, { key: `${ID}/daily-template`, value: "t/day.md" });
  const made = await run(DailyNote, { date: "2026-02-28" });
  expect(made.uri).toBe(at("Log book/days/2026-02-28.md"));
  expect(await text("Log book/days/2026-02-28.md")).toBe("# 2026-02-28\n\n- [ ] 2026-02-28\n");

  await run(SetSetting, { key: `${ID}/daily-template`, value: "gone.md" });
  await expect(run(DailyNote, { date: "2026-03-01" })).rejects.toThrow(/gone\.md is not there/);
  await expect(run(DailyNote, { date: "2026-02-30" })).rejects.toThrow(/not a day/);
});
