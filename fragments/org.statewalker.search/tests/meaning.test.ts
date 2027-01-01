// Search by meaning (statewalker/statewalker-root#1088): the application ships a model, the vectors
// are made in the background, and a search answers one order of what the words and the meaning
// found, filtered per caller as before. Without a model, or with the setting off, by words only.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WriteFile } from "@statewalker/system.files/api";
import { afterEach, expect, test, vi } from "vitest";
import { ID, MEANING, Reindex, Search, Status } from "../src/api.js";
import { closestIn, embedText, modelOf } from "../src/meaning.js";
import { type Json, RT, start } from "./app.js";
import { modelFiles, shipModel } from "./model.js";

type App = Awaited<ReturnType<typeof start>>;
let app: App | undefined;
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

const DOCS = {
  "resource://notes/fleet.md": "# Fleet\nOur automobile is blue.",
  "resource://notes/health.md": "# Health\nThe physician comes on Monday.",
  "resource://notes/pay.md": "# Pay\nThe salary is paid monthly.",
  "resource://notes/words.md": "# Words\nNothing the small model knows.",
};

async function seeded(options: Parameters<typeof start>[1]) {
  app = await start(["notes"], options);
  for (const [uri, text] of Object.entries(DOCS)) await app.ok(app.alice, WriteFile, { uri, text });
  await app.ok(app.alice, Reindex, {});
  return app;
}

const statusOf = async ({ ok, alice }: App) => (await ok(alice, Status, {})).indexes[0];
/** Waits until the vectors are made. */
const prepared = (a: App) =>
  vi.waitFor(async () => {
    const { documents, meaning } = await statusOf(a);
    expect([documents, meaning]).toEqual([documents, documents]);
    return documents as number;
  }, 10_000);
const turn = (a: App, on: boolean) =>
  a.h.api("runtime", RT, "setSetting", `workspace://${RT}`, `${ID}/${MEANING}`, on);
const find = async (a: App, query: string, token = a.alice, args = {}) =>
  (await a.ok(token, Search, { query, ...args })).results.map((r: Json) => [r.path, r.by]);

test("a text is found by its meaning, by its words, or by both, and says which", async () => {
  const a = await seeded({ shipped: await shipModel() });
  expect(await prepared(a)).toBe(4);
  // no word in common, another language
  expect(await find(a, "car")).toEqual([["fleet.md", ["meaning"]]]);
  expect(await find(a, "Arzt")).toEqual([["health.md", ["meaning"]]]);
  expect(await find(a, "nothing")).toEqual([["words.md", ["words"]]]);
  // both ways first, then one
  expect(await find(a, "salary doctor")).toEqual([
    ["pay.md", ["words", "meaning"]],
    ["health.md", ["meaning"]],
  ]);
  const [hit] = (await a.ok(a.alice, Search, { query: "car", text: true })).results;
  expect(hit).toMatchObject({ key: "fleet", snippet: "Our automobile is blue.", startLine: 1 });
  expect(hit.text).toBe("Our automobile is blue.");
  // what no text says stays not found, by meaning too
  expect(await find(a, "garden")).toEqual([]);
  expect(await find(a, "car", a.alice, { extensions: ["txt"] })).toEqual([]);
});

test("a caller gets by meaning only what they may read", async () => {
  const a = await seeded({ shipped: await shipModel() });
  await prepared(a);
  await a.owner("setRules", [
    { path: "resource://notes/fleet.md", mode: "hidden", role: "viewer" },
    { path: "resource://notes/health.md", mode: "hidden", agent: true },
  ]);
  expect(await find(a, "car", a.bob)).toEqual([]);
  expect((await a.ok(a.bob, Status, {})).indexes[0]).toMatchObject({ documents: 3, meaning: 3 });
  expect(await find(a, "doctor", a.agent)).toEqual([]);
  expect(await find(a, "doctor", a.bob)).toEqual([["health.md", ["meaning"]]]);
});

test("the vectors follow the files, and go on after a restart", async () => {
  const a = await seeded({ shipped: await shipModel() });
  await prepared(a);
  await a.ok(a.alice, WriteFile, {
    uri: "resource://notes/fleet.md",
    text: "# Fleet\nWe have flowers now.",
  });
  // its words at once, its old meaning no more
  expect(await find(a, "flowers")).toEqual([["fleet.md", expect.arrayContaining(["words"])]]);
  expect(await find(a, "car")).toEqual([]);
  await a.h.sleep();
  await prepared(a);
  expect(await find(a, "garden")).toEqual([["fleet.md", ["meaning"]]]);
});

test("another revision of the model makes the vectors again, and keeps the words", async () => {
  const data = mkdtempSync(join(tmpdir(), "search-data-"));
  const shipped = await shipModel("r1");
  const first = await seeded({ shipped, data });
  await prepared(first);
  const { indexed } = await statusOf(first);
  await first.h.close();
  await shipModel("r2", shipped);
  app = await start(["notes"], { shipped, data, again: true });
  expect(await find(app, "physician")).toEqual([["health.md", expect.arrayContaining(["words"])]]);
  expect(await prepared(app)).toBe(4);
  expect(await find(app, "car")).toEqual([["fleet.md", ["meaning"]]]);
  expect(indexed).toBeGreaterThan(0);
});

test("turned off in Settings: words only; on again: by meaning too", async () => {
  const a = await seeded({ shipped: await shipModel() });
  await prepared(a);
  await turn(a, false);
  expect(await find(a, "car")).toEqual([]);
  expect(await find(a, "automobile")).toEqual([["fleet.md", ["words"]]]);
  expect((await statusOf(a)).meaning).toBeUndefined();
  // written while it is off: its vectors are made once it is on
  await a.ok(a.alice, WriteFile, { uri: "resource://notes/new.md", text: "An auto." });
  expect(await find(a, "auto")).toEqual([["new.md", ["words"]]]);
  await turn(a, true);
  expect(await prepared(a)).toBe(5);
  expect((await find(a, "car")).map(([path]: [string]) => path).sort()).toEqual([
    "fleet.md",
    "new.md",
  ]);
});

test("an application that ships no model searches by words", async () => {
  const a = await seeded({});
  expect((await statusOf(a)).meaning).toBeUndefined();
  expect(await find(a, "car")).toEqual([]);
  expect(await find(a, "automobile")).toEqual([["fleet.md", ["words"]]]);
});

test("with a model, a new project is read before anyone searches it", async () => {
  app = await start(["notes"], { shipped: await shipModel() });
  const a = app;
  await a.ok(a.alice, WriteFile, {
    uri: "resource://notes/site/.project/manifest.json",
    text: '{"name":"site"}',
  });
  await vi.waitFor(async () => {
    const { indexes } = await a.ok(a.alice, Status, {});
    expect(indexes.map((i: Json) => [i.project, i.indexed > 0])).toEqual([
      ["resource://notes", true],
      ["resource://notes/site", true],
    ]);
  }, 5000);
});

test("several folders are searched in one order, each block once", async () => {
  const a = await seeded({ shipped: await shipModel() });
  for (const [uri, text] of [
    ["resource://notes/a/in/car.md", "# Car\nThe car."],
    ["resource://notes/b/auto.md", "# Auto\nOne more car."],
  ])
    await a.ok(a.alice, WriteFile, { uri, text });
  await a.ok(a.alice, Reindex, {});
  await prepared(a);
  const at = (...names: string[]) => names.map((n) => `resource://notes/${n}`);
  const search = async (folders: string[]) =>
    (await a.ok(a.alice, Search, { query: "car", folders })).results;
  const alone = await search(at("a", "b"));
  expect(alone.map((r: Json) => r.path).sort()).toEqual(["a/in/car.md", "b/auto.md"]);
  // a folder in another one, and one named twice, add nothing
  expect(await search(at("a", "a/in", "b", "b"))).toEqual(alone);
  await expect(search(at("a", "nowhere-else/x")).then((r) => r.length)).resolves.toBe(1);
}, 60_000);

test("a long text is embedded a piece at a time, all of it", async () => {
  const files = await modelFiles();
  const model = await modelOf({
    read: async (file) => files.get(file.replace("model/", "")),
  });
  if (!model) throw new Error("no model");
  const all = "car automobile auto doctor physician arzt money salary gehalt garden flowers ";
  const embed = vi.spyOn(model, "embed");
  const long = await embedText(model, all.repeat(100));
  // a piece at a time, and the same vector as the short text that says the same
  for (const [text] of embed.mock.calls) expect(text.length).toBeLessThanOrEqual(2000);
  const short = await model.embed(all);
  for (const [i, v] of (short ?? []).entries()) expect(long?.[i]).toBeCloseTo(v, 1);
  expect(await embedText(model, "zzz ".repeat(1000))).toBeUndefined();
  // the end of a text counts, however long it is
  const end = await embedText(model, `${"zzz ".repeat(1500)}car`);
  expect(end).toEqual(await model.embed("car"));
}, 60_000);

test("how close the closest part of a text is to each phrase, however long the text", async () => {
  const shipped = await modelFiles();
  const model = await modelOf({
    read: async (path: string, range?: { offset: number; length: number }) =>
      shipped
        .get(path.replace("model/", ""))
        ?.slice(range?.offset ?? 0, range ? range.offset + range.length : undefined),
  });
  if (!model) throw new Error("no model");
  const rest = "garden flowers ".repeat(200);
  const near = await closestIn(model, ["car", "doctor", "nothing"], `${rest} automobile auto car `);
  expect(near[0]).toBeGreaterThan(0.05);
  expect(near.slice(1)).toEqual([0, 0]);
  const [alone] = await closestIn(model, ["car"], "automobile");
  expect(alone).toBeCloseTo(1, 1);
});
