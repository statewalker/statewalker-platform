// The chain (src/chain.ts), on the test application in the Node host with a step that counts words
// and a slow one after it (tests/chain-steps.ts): each file read and cut whatever its type; a
// change running only its own steps; a wait for some steps not held up by a slower one; the state
// resumed after a restart; a long run going on as a job; each caller reading what they see.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineFragment } from "@statewalker/core.sdk";
import { Delete } from "@statewalker/system.files/api";
import jobsFragment from "@statewalker/system.jobs";
import { type JobInfo, ListJobs } from "@statewalker/system.jobs/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { CONTENT, type DocumentPiece, ID, PIECES, type StoredSection } from "../src/api.js";
import { LIMITS } from "../src/chain.js";
import { piecesOf } from "../src/pieces.js";
import { start, until } from "./app.js";
import steps, { Failures, gate, LETTERS, Read, Ready, Rows, ran, WORDS } from "./chain-steps.js";

const PLACE = "w/site";
const SITE = `resource://${PLACE}`;
/** A fragment to install: the runtime's workspace is replaced. */
const extra = defineFragment({ id: "org.statewalker.build.tests-extra" });
const limits = { ...LIMITS };
let app: Awaited<ReturnType<typeof start>> | undefined;
beforeEach(() => {
  ran.length = 0;
  Object.assign(gate, { open: Promise.resolve(), version: "1", delay: 0 });
});
afterEach(async () => {
  Object.assign(LIMITS, limits);
  await app?.h.close();
  app = undefined;
});

async function site(files: Record<string, string>, data?: string) {
  app = await start(["w"], [steps, jobsFragment], { offered: [extra], ...(data ? { data } : {}) });
  const a = app;
  await a.write(a.alice, `${SITE}/.project/manifest.json`, JSON.stringify({ name: "site" }));
  for (const [path, text] of Object.entries(files)) await a.write(a.alice, `${SITE}/${path}`, text);
  return a;
}
type App = Awaited<ReturnType<typeof site>>;

const ready = (a: App, steps?: string[], project = PLACE) =>
  a
    .ok<{ error?: string }>(a.alice, Ready, { project, ...(steps ? { steps } : {}) })
    .then(({ error }) => expect(error).toBeUndefined());
const rows = async (a: App, collection: string, token = a.alice, project = PLACE) => {
  type Row = { path: string; value: unknown };
  const r = await a.ok<{ rows: Row[] }>(token, Rows, { project, collection });
  return Object.fromEntries(r.rows.map(({ path, value }) => [path, value]));
};
const read = (a: App, path: string, token = a.alice) =>
  a.ok<{ sections?: StoredSection[]; pieces?: DocumentPiece[] }>(token, Read, {
    project: PLACE,
    path,
  });

test("each file is read through its adapter, cut into pieces, and given to the next steps", async () => {
  const a = await site({
    "a.md": "# One\n\nalpha beta\n\n## Two\n\ngamma\n",
    "b.txt": "delta\n",
    "c.txt": "\u0000x",
    ".hidden/d.md": "# no\n",
    "node_modules/m/e.md": "# no\n",
  });
  await ready(a);
  expect(await rows(a, CONTENT)).toEqual({
    "a.md": { hash: expect.any(String), sections: 2 },
    "b.txt": { hash: expect.any(String), sections: 1 },
    "c.txt": { unread: "not-text" },
  });
  expect(Object.keys(await rows(a, PIECES))).toEqual(["a.md", "b.txt"]);
  expect(Object.keys(await rows(a, "words"))).toEqual(["a.md", "b.txt"]);
  const { sections, pieces } = await read(a, "a.md");
  expect(sections?.map((s) => [s.key, s.level])).toEqual([
    ["one", 1],
    ["two", 2],
  ]);
  expect(pieces?.[1]).toMatchObject({ section: "two", part: 0, title: "Two" });
  expect(pieces?.[1]?.text).toContain("gamma");
});

test("a change runs its own steps only; a removed file leaves nothing", async () => {
  const a = await site({ "a.md": "# A\n\none\n", "b.md": "# B\n\ntwo\n" });
  await ready(a);
  ran.length = 0;
  await a.write(a.alice, `${SITE}/a.md`, "# A\n\none more\n");
  await ready(a);
  expect(ran).toEqual(["words a.md", "letters a.md"]);
  // the same text written again: read, and nothing after it
  ran.length = 0;
  await a.write(a.alice, `${SITE}/a.md`, "# A\n\none more\n");
  await ready(a);
  expect(ran).toEqual([]);
  await a.ok(a.alice, Delete, { uri: `${SITE}/b.md`, confirm: false });
  await ready(a);
  expect(Object.keys(await rows(a, "words"))).toEqual(["a.md"]);
  expect(await read(a, "b.md")).toEqual({});
  // a change is followed without anyone asking
  await a.write(a.alice, `${SITE}/c.md`, "# C\n");
  await until(async () => "c.md" in (await rows(a, "words")));
});

test("a wait for some steps is not held up by a slower one", async () => {
  const a = await site({ "a.md": "# A\n\none\n" });
  let open = () => {};
  gate.open = new Promise<void>((r) => {
    open = r;
  });
  await ready(a, [WORDS]);
  expect(ran).toEqual(["words a.md"]);
  open();
  await ready(a, [LETTERS]);
  expect(ran).toEqual(["words a.md", "letters a.md"]);
});

test("each caller reads what they see, and a project hidden from them does not exist", async () => {
  const a = await site({ "a.md": "# A\n", "private/q3.md": "# Q3\n\nFAIL\n" });
  await a.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/private`, mode: "hidden", user: "bob" },
  ]);
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT))).toEqual(["a.md", "private/q3.md"]);
  expect(Object.keys(await rows(a, CONTENT, a.bob))).toEqual(["a.md"]);
  expect(await read(a, "private/q3.md", a.bob)).toEqual({});
  const failures = async (token: string) =>
    (await a.ok<{ failures: object[] }>(token, Failures, { project: PLACE })).failures;
  expect(await failures(a.alice)).toEqual([
    { step: WORDS, path: "private/q3.md", error: expect.stringContaining("no words") },
  ]);
  expect(await failures(a.bob)).toEqual([]);
  await a.h.api("runtime", "alice/build", "setRules", [
    { path: SITE, mode: "hidden", user: "bob" },
  ]);
  const no = (token: string, project: string) =>
    a.ok<{ error?: string }>(token, Ready, { project }).then((r) => r.error);
  expect(await no(a.bob, PLACE)).toBe(`No project "${SITE}"`);
  expect(await no(a.alice, "w/none")).toBe('No project "resource://w/none"');
});

test("a mount's files outside its projects are a place of their own", async () => {
  const a = await site({ "a.md": "# A\n" });
  await a.write(a.alice, "resource://w/loose.md", "# Loose\n");
  await ready(a, undefined, "w");
  expect(Object.keys(await rows(a, "words", a.alice, "w"))).toEqual(["loose.md"]);
});

test("after a restart only what changed runs; a step's new version runs that step again", async () => {
  const a = await site(
    { "a.md": "# A\n\none\n", "b.md": "# B\n" },
    mkdtempSync(join(tmpdir(), "chain-")),
  );
  await ready(a);
  ran.length = 0;
  await a.restart();
  await a.write(a.alice, `${SITE}/b.md`, "# B\n\nmore\n");
  await ready(a);
  expect(ran).toEqual(["words b.md", "letters b.md"]);
  ran.length = 0;
  gate.version = "2";
  await a.restart();
  await ready(a);
  expect(ran).toEqual(["words a.md", "words b.md"]);
});

test("more files than a place holds: the first are kept, and those that go make room", async () => {
  LIMITS.files = 2;
  const a = await site({ "a.md": "# A\n", "b.md": "# B\n", "c.md": "# C\n" });
  await ready(a);
  const kept = Object.keys(await rows(a, CONTENT));
  expect(kept).toHaveLength(2);
  await a.ok(a.alice, Delete, { uri: `${SITE}/${kept[0]}`, confirm: false });
  LIMITS.rescanMs = 0;
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(2);
});

test("a fragment installed meanwhile: the next workspace goes on with the same products", async () => {
  const a = await site({ "a.md": "# A\n" });
  await ready(a);
  ran.length = 0;
  await a.h.api("runtime", "alice/build", "install", extra.id);
  await a.write(a.alice, `${SITE}/b.md`, "# B\n");
  await ready(a);
  expect(ran).toEqual(["words b.md", "letters b.md"]);
});

test("long work goes on as the runtime's job, and ends after a restart of the host", async () => {
  Object.assign(LIMITS, { budgetMs: 0, stepMs: 0 });
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`f${i}.md`, `# F${i}\n`]));
  const a = await site(files, mkdtempSync(join(tmpdir(), "chain-")));
  gate.delay = 100;
  void a.run(a.alice, Ready, { project: PLACE }).catch(() => {});
  const jobs = async () =>
    (await a.ok<{ jobs: JobInfo[] }>(a.alice, ListJobs, {})).jobs.filter((j) => j.fragment === ID);
  await until(async () => ran.some((r) => r.startsWith("words")) && (await jobs()).length === 1);
  expect((await jobs())[0]).toMatchObject({ starter: "", title: "Read the files of site" });
  await a.restart();
  await until(async () => (await jobs())[0]?.status === "complete", 30_000);
  expect(Object.keys(await rows(a, "letters"))).toHaveLength(60);
}, 60_000);

test("a section is cut at its paragraphs, lines, sentences or words, and nothing is lost", () => {
  const section = (markdown: string): StoredSection => ({
    key: "k",
    title: "K",
    level: 1,
    place: { page: 3 },
    markdown,
  });
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
  const text = `${words(20)}\n\n${words(30)}\n\n${words(200)}`;
  const pieces = piecesOf([section(text), section("  \n")], 200);
  expect(pieces.every((p) => p.text.length <= 200)).toBe(true);
  expect(pieces.map((p) => p.part)).toEqual(pieces.map((_, i) => i));
  expect(pieces[0]?.place).toEqual({ page: 3 });
  expect(pieces.flatMap((p) => p.text.split(/\s+/))).toEqual(text.split(/\s+/));
  // no place to cut, and a character of two halves where the piece would end
  const solid = piecesOf([section(`${"x".repeat(199)}😀${"y".repeat(300)}`)], 200);
  expect(solid.map((p) => p.text).join("")).toBe(`${"x".repeat(199)}😀${"y".repeat(300)}`);
  expect(solid[1]?.text.startsWith("😀")).toBe(true);
  // a long text takes a time that grows with its length only
  const at = Date.now();
  expect(piecesOf([section("a ".repeat(1_000_000))]).length).toBeGreaterThan(900);
  expect(Date.now() - at).toBeLessThan(2000);
});
