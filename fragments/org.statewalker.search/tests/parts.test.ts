// Search by parts of words (statewalker/statewalker-root#1098): what is typed is found inside longer
// words too, after the whole ones, and said to be a part; only for who may read it; the index
// follows the files and its setting.

import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { WriteFile } from "@statewalker/system.files/api";
import { afterEach, expect, test, vi } from "vitest";
import { ID, PARTS, Reindex, Search, Status } from "../src/api.js";
import { around, partsOf, patternOf } from "../src/parts.js";
import { type Json, RT, start } from "./app.js";
import { shipModel } from "./model.js";

type App = Awaited<ReturnType<typeof start>>;
let app: App | undefined;
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

async function seeded(docs: Record<string, string>) {
  app = await start(["notes"]);
  await turn(app, true);
  // the server part learns of its settings with a search
  await find(app, "first");
  for (const [path, text] of Object.entries(docs))
    await app.ok(app.alice, WriteFile, { uri: `resource://notes/${path}`, text });
  await app.ok(app.alice, Reindex, {});
  return app;
}
const DOCS = {
  "phone.md": "# Phone\nOne phone.",
  "shop.md": "# Shop\nWe sell smartphones.",
  "code.md": "# Code\nCall fooBar(1) first.",
};
const turn = (a: App, on: boolean) =>
  a.h.api("runtime", RT, "setSetting", `workspace://${RT}`, `${ID}/${PARTS}`, on);
const find = async (a: App, query: string, token = a.alice, args = {}) =>
  (await a.ok(token, Search, { query, ...args })).results.map((r: Json) => [r.path, r.by]);

test("what is typed is found inside longer words, after the whole ones", async () => {
  const a = await seeded(DOCS);
  expect(await find(a, "Phone")).toEqual([
    ["phone.md", ["words"]],
    ["shop.md", ["parts"]],
  ]);
  expect(await find(a, "oBar(1")).toEqual([["code.md", ["parts"]]]);
  // each of the words, in the same block
  expect(await find(a, "martph sel")).toEqual([["shop.md", ["parts"]]]);
  expect(await find(a, "martph fooB")).toEqual([]);
  // too short to look for inside others
  expect(await find(a, "ph")).toEqual([]);
  const [hit] = (await a.ok(a.alice, Search, { query: "martph" })).results;
  expect(hit).toMatchObject({ key: "shop", snippet: "We sell smartphones." });
  expect(await find(a, "martph", a.alice, { extensions: ["txt"] })).toEqual([]);
  expect(await find(a, "martph", a.alice, { under: "resource://notes/shop.md" })).toHaveLength(1);
});

/** The tables of the indexes of parts, in the objects' files. */
function gramTables(data: string): string[] {
  const files = readdirSync(data, { recursive: true, encoding: "utf8" }).filter((f) =>
    /FragmentDO[/\\_][0-9a-f]{64}\.sqlite$/.test(f),
  );
  expect(files).not.toEqual([]);
  return files.flatMap((f) => {
    const db = new DatabaseSync(join(data, f), { readOnly: true });
    const names = db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'idx_g%'").all();
    db.close();
    return names.map(({ name }) => String(name));
  });
}

test("a caller gets only what they may read", async () => {
  const a = await seeded(DOCS);
  await a.owner("setRules", [
    { path: "resource://notes/shop.md", mode: "hidden", role: "viewer" },
    { path: "resource://notes/code.md", mode: "hidden", agent: true },
  ]);
  expect(await find(a, "martph", a.bob)).toEqual([]);
  expect(await find(a, "oBar", a.bob)).toEqual([["code.md", ["parts"]]]);
  expect(await find(a, "oBar", a.agent)).toEqual([]);
});

test("off until it is turned on in Settings", async () => {
  const data = mkdtempSync(join(tmpdir(), "search-parts-"));
  app = await start(["notes"], { data });
  const a = app;
  await a.ok(a.alice, WriteFile, { uri: "resource://notes/shop.md", text: DOCS["shop.md"] });
  expect(await find(a, "martph")).toEqual([]);
  const tables = () => gramTables(data).length;
  expect(tables()).toBe(0);
  await turn(a, true);
  await vi.waitFor(async () => expect(await find(a, "martph")).toHaveLength(1), 10_000);
  expect(tables()).toBeGreaterThan(0);
  await turn(a, false);
  expect(await find(a, "martph")).toEqual([]);
  await vi.waitFor(() => expect(tables()).toBe(0), 10_000);
}, 30_000);

test("a new project, read before anyone searches it, leaves the index of the others", async () => {
  const data = mkdtempSync(join(tmpdir(), "search-parts-"));
  app = await start(["notes"], { data, shipped: await shipModel() });
  const a = app;
  await a.ok(a.alice, WriteFile, { uri: "resource://notes/shop.md", text: DOCS["shop.md"] });
  await turn(a, true);
  await vi.waitFor(async () => expect(await find(a, "martph")).toHaveLength(1), 10_000);
  const before = gramTables(data);
  await a.h.sleep();
  await a.ok(a.alice, WriteFile, {
    uri: "resource://notes/site/.project/manifest.json",
    text: '{"name":"site"}',
  });
  await vi.waitFor(async () => {
    const { indexes } = await a.ok(a.alice, Status, {});
    expect(indexes.every((i: Json) => i.indexed > 0) && indexes.length).toBe(2);
  }, 5000);
  // not dropped and made anew, which takes long in a large project
  expect(gramTables(data)).toEqual(expect.arrayContaining(before));
}, 30_000);

test("the index follows the files, and its setting", async () => {
  const a = await seeded(DOCS);
  const shop = { uri: "resource://notes/shop.md", text: "# Shop\nWe sell lampshades." };
  await a.ok(a.alice, WriteFile, shop);
  expect(await find(a, "martph")).toEqual([]);
  expect(await find(a, "ampsh")).toEqual([["shop.md", ["parts"]]]);
  await turn(a, false);
  expect(await find(a, "ampsh")).toEqual([]);
  await a.ok(a.alice, WriteFile, {
    uri: "resource://notes/new.md",
    text: "# New\nStreetlamps.",
  });
  expect(await find(a, "streetlamps")).toEqual([["new.md", ["words"]]]);
  await turn(a, true);
  // caught up with in the background
  await vi.waitFor(async () => {
    expect((await find(a, "lamp")).map(([path]: [string]) => path).sort()).toEqual([
      "new.md",
      "shop.md",
    ]);
    expect(await find(a, "oBar")).toHaveLength(1);
  }, 10_000);
  await a.h.sleep();
  expect(await find(a, "ampsh")).toEqual([["shop.md", ["parts"]]]);
}, 30_000);

test("common parts, and texts made to be slow, are answered at once", async () => {
  const same = `${"a".repeat(7000)}\n\n`.repeat(200);
  const common = Array.from(
    { length: 900 },
    (_, i) => `# S${i}\n\nexport function step${i}() {}\n`,
  );
  const a = await seeded({
    "one.md": same,
    "two.md": same,
    "steps.md": common.join("\n"),
    "znew.md": "# New\n\nexport function myFooBar(xy) {}\n",
  });
  const started = performance.now();
  expect(await find(a, "aaa")).not.toEqual([]);
  const long = [40, 39, 38, 37, 36].map((n) => "a".repeat(n)).join(" ");
  expect(await find(a, long)).not.toEqual([]);
  // one part in every section, the other in one: found, however many come before it
  expect(await find(a, "unction ooBar(")).toEqual([["znew.md", ["parts"]]]);
  expect((await find(a, "function FooBar"))[0]).toBeDefined();
  // under two seconds alone; a shared runner takes twice that
  expect(performance.now() - started).toBeLessThan(8000);
}, 30_000);

test("hidden files don't use up what a search may find", async () => {
  const many = Array.from({ length: 900 }, (_, i) => `# S${i}\n\nA function.\n`).join("\n");
  const a = await seeded({ "secret/many.md": many, "znew.md": "# New\n\nMy function.\n" });
  await a.owner("setRules", [{ path: "resource://notes/secret", mode: "hidden", role: "viewer" }]);
  expect(await find(a, "unctio", a.bob)).toEqual([["znew.md", ["parts"]]]);
}, 30_000);

test("the parts a query looks for, and the words around one", () => {
  expect(partsOf('Is "fooBar(" in a lamp, or lamp?')).toEqual(["foobar(", "lamp"]);
  expect(partsOf("lamps lamp amp")).toEqual(["lamps"]);
  expect(partsOf(`${"x".repeat(41)} of`)).toEqual([]);
  const match = (parts: string[], text: string) => new RegExp(patternOf(parts), "gi").exec(text);
  expect(match(["a.b(", "c$"], "A C$ and a.b(")?.[0]).toBe("A C$ and a.b(");
  expect(match(["a.b(", "c$"], "axb( c$")).toBeNull();
  const text = `${"before ".repeat(40)}Smartphones${" after".repeat(40)}`;
  expect(around(text, "martph")).toMatch(/^…before .*Smartphones after.* after…$/);
  expect(around("Smartphones", "martph")).toBe("Smartphones");
  expect(around(text, "lamp")).toBeUndefined();
});

test("turned off and on again with a sleep between and no search, it takes the files again", async () => {
  const a = await seeded(DOCS);
  expect(await find(a, "martph")).toHaveLength(1);
  await a.h.sleep();
  await turn(a, false);
  // the runtime wakes and drops the index, and nobody opens the project
  await a.ok(a.alice, Status, { under: "resource://notes/shop.md" });
  await a.h.sleep();
  await turn(a, true);
  await vi.waitFor(async () => expect(await find(a, "martph")).toHaveLength(1), 10_000);
}, 30_000);
