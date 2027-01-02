// The searches beside words: only by the indexes asked for, the documents closest in meaning to
// one, and the lines a regular expression matches.

import { testHost } from "@statewalker/core.host.node/testing";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { afterEach, expect, test } from "vitest";
import {
  CreateIndex,
  FindSimilar,
  RemoveIndex,
  Search,
  SearchPattern,
  Status,
  UpdateIndex,
} from "../src/api.js";
import { refusedPattern, wordsIn } from "../src/patterns.js";
import { type Json, start } from "./app.js";
import { shipModel } from "./model.js";

let app: Awaited<ReturnType<typeof start>>;
afterEach(() => app?.h.close());

const SITE = "resource://notes/site";
const WAIT = { timeout: 10_000 };

async function seeded(files: Record<string, string>, options: Parameters<typeof start>[1] = {}) {
  app = await start(["notes"], options);
  const { ok, alice } = app;
  const write = (path: string, text: string) =>
    ok(alice, WriteFile, { uri: `resource://notes/${path}`, text });
  await write("site/.project/manifest.json", JSON.stringify({ name: "Site" }));
  for (const [path, text] of Object.entries(files)) await write(path, text);
  const full = async (kind: "meaning" | "parts") => {
    await ok(alice, Search, { query: "anything" });
    await expect
      .poll(async () => {
        const { indexes } = await ok(alice, Status);
        const its = indexes.filter((i: Json) => i.kinds.includes(kind));
        return its.length > 0 && its.every((i: Json) => i[kind] === i.documents);
      }, WAIT)
      .toBe(true);
  };
  return { ...app, write, full };
}

test("a search asks only the indexes it names", async ({ skip }) => {
  skip(
    testHost === "archive",
    "an installed fragment is given no shipped files, so no model (#767)",
  );
  const { run, ok, alice, full } = await seeded(
    {
      "site/a.md": "# A\nA car.",
      "site/b.md": "# B\nAn automobile.",
      "site/c.md": "# C\nCarpets.",
    },
    { shipped: await shipModel() },
  );
  await ok(alice, UpdateIndex, { project: "Site", kinds: ["meaning", "parts"] });
  await full("meaning");
  await full("parts");
  const find = async (...by: string[]) => {
    const { results } = await ok(alice, Search, { query: "car", ...(by.length ? { by } : {}) });
    return Object.fromEntries(results.map((r: Json) => [r.path, r.by.join()]));
  };
  expect(await find("words")).toEqual({ "a.md": "words" });
  expect(await find("meaning")).toEqual({ "a.md": "meaning", "b.md": "meaning" });
  expect(await find("parts")).toEqual({ "a.md": "parts", "c.md": "parts" });
  expect(await find("words", "parts")).toEqual({ "a.md": "words", "c.md": "parts" });
  expect(Object.keys(await find()).sort()).toEqual(["a.md", "b.md", "c.md"]);
  expect((await run(alice, Search, { query: "car", by: [] })).code).toBe("invalid-input");
}, 30_000);

test("the documents closest in meaning to a document, a section or a text, as the caller sees them", async ({
  skip,
}) => {
  skip(
    testHost === "archive",
    "an installed fragment is given no shipped files, so no model (#767)",
  );
  const { run, ok, owner, alice, bob, full } = await seeded(
    {
      "site/car.md": "# Car\nA car.\n\n# Pay\nMoney.",
      "site/auto.md": "# Auto\nAn automobile.\n\n# Again\nThe car.",
      "site/doctor.md": "# Doctor\nA physician.",
      "site/pay.md": "# Pay\nA salary.",
      "secret.md": "# Secret\nThe auto.",
    },
    { shipped: await shipModel() },
  );
  await full("meaning");
  const similar = async (args: object, token = alice) =>
    (await ok(token, FindSimilar, args)).results.map((r: Json) => r.path);
  const uri = `${SITE}/car.md`;
  // each document once, and never itself
  expect((await similar({ text: "automobile" })).sort()).toEqual([
    "auto.md",
    "car.md",
    "secret.md",
  ]);
  expect((await similar({ uri, key: "car" })).sort()).toEqual(["auto.md", "secret.md"]);
  expect(await similar({ uri, key: "pay" })).toEqual(["pay.md"]);
  expect((await similar({ uri })).sort()).toEqual(["auto.md", "pay.md", "secret.md"]);
  expect(await similar({ uri, key: "car", under: SITE, limit: 1 })).toEqual(["auto.md"]);
  // compared from outside the folder searched
  expect((await similar({ uri: "resource://notes/secret.md", under: SITE })).sort()).toEqual([
    "auto.md",
    "car.md",
  ]);
  await owner("setRules", [{ path: "resource://notes/secret.md", mode: "hidden", role: "viewer" }]);
  expect((await similar({ text: "automobile" }, bob)).sort()).toEqual(["auto.md", "car.md"]);
  const code = async (args: object, token = alice) => (await run(token, FindSimilar, args)).code;
  expect(await code({ uri: "resource://notes/secret.md" }, bob)).toBe("not-found");
  expect(await code({ uri: `${SITE}/none.md` })).toBe("nothing-there");
  expect(await code({ uri, key: "none" })).toBe("nothing-there");
  expect(await code({})).toBe("nothing-to-compare");
  expect(await code({ uri, text: "car" })).toBe("nothing-to-compare");
  await ok(alice, RemoveIndex, { project: "Site", kinds: ["meaning"], confirm: false });
  expect(await code({ uri, under: SITE })).toBe("no-meaning");
}, 30_000);

const LINES = {
  "site/a.md":
    "---\ntag: x\n---\n\nBefore.\n\n# First\n\nOne TODO here.\n\n## Second ##\nfixme(1)\n",
  "site/code.ts": "\n\nconst a = 1;\n// TODO later\nconst text = `\n```\n`;\n",
  "site/long.txt": `${"x".repeat(1000)}TODO${"y".repeat(1000)}\nend`,
  "site/deck.pages": "Nothing\n\nTODO on a page",
  "other.md": "# Other\nTODO elsewhere",
};

test("a pattern finds lines, with their numbers as they are in the file", async () => {
  const { run, ok, owner, alice, bob } = await seeded(LINES);
  const find = async (pattern: string, args: object = {}, token = alice) =>
    ok(token, SearchPattern, { pattern, ...args });
  const shown = ({ lines }: Json) => lines.map((l: Json) => [l.path, l.line, l.text]);
  const { lines, partial } = await find("TODO", { under: SITE });
  expect(partial).toBe(false);
  expect(lines.map((l: Json) => [l.path, l.key, l.line ?? `page ${l.page}`])).toEqual([
    ["a.md", "first", 9],
    ["code.ts", "text", 4],
    ["deck.pages", "page-2", "page 2"],
    ["long.txt", "p1", 1],
  ]);
  expect(lines[3].text).toContain("xTODOy");
  expect(lines[3].text.length).toBeLessThanOrEqual(300);
  // each line found is the file's own
  const all = await find(".", { under: SITE, extensions: ["md", ".TS"] });
  for (const { uri, line, text } of all.lines)
    expect((await ok(alice, ReadFile, { uri })).text.split("\n")[line - 1]).toBe(text);
  expect(shown(await find("^## |^const .*;$", { under: SITE }))).toEqual([
    ["a.md", 11, "## Second ##"],
    ["code.ts", 3, "const a = 1;"],
  ]);
  expect(shown(await find("FIXME", { under: SITE }))).toEqual([]);
  expect(shown(await find("FIXME", { under: SITE, ignoreCase: true }))).toEqual([
    ["a.md", 12, "fixme(1)"],
  ]);
  // a file of code is found by its symbols, each with its lines and without a fence
  const { results } = await ok(alice, Search, { query: "later", under: SITE, text: true });
  expect(results).toMatchObject([{ key: "text", title: "text", startLine: 4, endLine: 7 }]);
  expect(results[0].text).toBe("// TODO later\nconst text = `\n```\n`;");
  const one = await find("TODO", { limit: 1 });
  expect(one.lines).toHaveLength(1);
  expect(one.partial).toBe(true);
  await owner("setRules", [{ path: `${SITE}/a.md`, mode: "hidden", role: "viewer" }]);
  const his = await find("TODO", { extensions: ["md"] }, bob);
  expect(his.lines.map((l: Json) => l.path)).toEqual(["other.md"]);
  expect(await run(alice, SearchPattern, { pattern: "(a+)+$" })).toMatchObject({
    code: "bad-pattern",
  });
  await ok(alice, RemoveIndex, { project: "Site", confirm: false });
  expect((await find("TODO", { under: SITE })).lines).toEqual([]);
}, 30_000);

test("the index of parts of words leaves out the files that can't match, and changes no answer", async () => {
  const { ok, alice, write } = await seeded(LINES);
  const patterns = ["TODO", "^# First$|elsewhere", "^## Sec.*", "const", "x.", "[Tt]ODO", "tag: x"];
  const answers = () =>
    Promise.all(patterns.map((pattern) => ok(alice, SearchPattern, { pattern })));
  const before = await answers();
  expect(before.every((a) => a.lines.length)).toBe(true);
  await ok(alice, CreateIndex, { project: "Site", kinds: ["parts"] });
  await expect
    .poll(async () => (await ok(alice, Status, { under: SITE })).indexes[0].parts, WAIT)
    .toBe(4);
  expect(await answers()).toEqual(before);
  // one changed a moment ago is found all the same
  await write("site/late.md", "# Late\nTODO at once");
  const { lines } = await ok(alice, SearchPattern, { pattern: "at once" });
  expect(lines.map((l: Json) => l.path)).toEqual(["late.md"]);
}, 30_000);

test("no line is missed while the index of parts of words is being filled", async () => {
  const words = Array.from({ length: 1500 }, (_, i) => (i * 7919 + 1e6).toString(36)).join(" ");
  const files = Array.from({ length: 120 }, (_, i) => [`site/${i}.md`, `# D${i}\nTODO ${words}`]);
  const { ok, alice } = await seeded(Object.fromEntries(files));
  const pattern = "TODO|zzzz|yyyy|wwww|vvvv";
  /** Whether it has every line, or says that it has not (its time is over, on a busy machine). */
  const honest = async () => {
    const { lines, partial } = await ok(alice, SearchPattern, { pattern, limit: 200 });
    return partial || lines.length === files.length;
  };
  expect(await honest()).toBe(true);
  await ok(alice, CreateIndex, { project: "Site", kinds: ["parts"] });
  const filled = async () =>
    (await ok(alice, Status, { under: SITE })).indexes[0].parts === files.length;
  // asked all the time the index is being filled, and once after it
  for (let done = false; !done; ) {
    done = await filled();
    expect(await Promise.all(Array.from({ length: 6 }, honest))).not.toContain(false);
  }
}, 60_000);

test("a slow pattern stops after its 5 seconds, and lets others work meanwhile", async () => {
  const { ok, alice } = await seeded({ "site/a.log": `${"x".repeat(3990)}\n`.repeat(500) });
  let last = Date.now();
  let longest = 0;
  const timer = setInterval(() => {
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
  }, 10);
  const from = Date.now();
  const found = await ok(alice, SearchPattern, { pattern: "x?x?x?.*y" });
  clearInterval(timer);
  expect(found).toEqual({ lines: [], partial: true });
  expect(Date.now() - from).toBeLessThan(10_000);
  expect(longest).toBeLessThan(2000);
}, 60_000);

test("the words a pattern can't do without", () => {
  const cases: [string, string[] | undefined][] = [
    ["TODO|FIXME", ["TODO", "FIXME"]],
    ["import .*react", ["import"]],
    ["colou?rs", ["colo"]],
    ["colours?", ["colour"]],
    ["abc*", undefined],
    ["abcd*", ["abc"]],
    ["abc+d", ["abc"]],
    ["ab{2}cde", ["cde"]],
    ["\\bword\\b", ["word"]],
    ["\\d+abc", ["abc"]],
    ["\\x41bcd", ["bcd"]],
    ["\\u0041bcd", ["bcd"]],
    ["\\cAbcd", ["bcd"]],
    ["[abc]def|ghi", ["def", "ghi"]],
    ["[\\]x]yes!", ["yes"]],
    ["TODO|a", undefined],
    ["TODO|", undefined],
    ["été", undefined],
    [".", undefined],
  ];
  for (const [pattern, words] of cases) {
    expect(refusedPattern(pattern), pattern).toBeUndefined();
    expect(wordsIn(pattern), pattern).toEqual(words);
  }
});

test("the texts of a search's results fit in the size asked for, around what was found", async () => {
  const filler = Array.from({ length: 150 }, (_, i) => `Line ${i} of the log.`).join("\n");
  const { run, ok, alice } = await seeded({
    "site/log.md": `# Log\n${filler}\nThe zeppelin landed.\n${filler}`,
    "site/note.md": "# Note\nA zeppelin is coming.",
  });
  const { results } = await ok(alice, Search, { query: "zeppelin", size: 900 });
  const text = Object.fromEntries(results.map((r: Json) => [r.path, r.text]));
  // the short one whole, the long one with what is left
  expect(text["note.md"]).toBe("A zeppelin is coming.");
  expect(text["log.md"]).toContain("The zeppelin landed.");
  expect(text["log.md"].length).toBeGreaterThan(700);
  expect(text["log.md"].length).toBeLessThan(882);
  expect((await ok(alice, Search, { query: "zeppelin" })).results[0].text).toBeUndefined();
  expect((await run(alice, Search, { query: "zeppelin", size: 1 })).code).toBe("invalid-input");
});
