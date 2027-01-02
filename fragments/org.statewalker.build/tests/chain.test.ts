// The chain (src/chain.ts), on the test application in the Node host with a step that counts words
// and a slow one after it (tests/chain-steps.ts): each file read and cut whatever its type; a
// change running only its own steps; a wait for some steps not held up by a slower one; the state
// resumed after a restart; a long run going on as a job; each caller reading what they see.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineFragment } from "@statewalker/core.sdk";
import { Delete, Rename } from "@statewalker/system.files/api";
import jobsFragment from "@statewalker/system.jobs";
import { type JobInfo, ListJobs } from "@statewalker/system.jobs/api";
import { FilesKV } from "@statewalker/webrun-builder";
import { FilesRpcClient } from "@statewalker/webrun-files-rpc";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  type Again,
  CONTENT,
  type DocumentPiece,
  ID,
  PIECES,
  type StoredSection,
} from "../src/api.js";
import { hostEnded, LIMITS } from "../src/chain.js";
import { piecesOf } from "../src/pieces.js";
import { start, until } from "./app.js";
import steps, {
  Failures,
  gate,
  heard,
  JobStep,
  Kept,
  LETTERS,
  Listen,
  many,
  Read,
  Ready,
  Refresh,
  Replaced,
  Rows,
  ran,
  reader,
  State,
  stopping,
  stored,
  WORDS,
} from "./chain-steps.js";

const PLACE = "w/site";
const SITE = `resource://${PLACE}`;
/** A fragment to install: the runtime's workspace is replaced. */
const extra = defineFragment({ id: "org.statewalker.build.tests-extra" });
const limits = { ...LIMITS };
let app: Awaited<ReturnType<typeof start>> | undefined;
beforeEach(() => {
  ran.length = 0;
  heard.length = 0;
  stored.clear();
  Object.assign(gate, {
    open: Promise.resolve(),
    version: "1",
    delay: 0,
    batch: undefined,
    off: false,
    between: false,
    asked: () => {},
    answers: Promise.resolve(),
  });
  Object.assign(many, { reads: 0, most: 0, takes: 20, started: [] });
  many.hangs.clear();
  many.fails.clear();
  Object.assign(reader, { reads: 0, refused: 0, stuck: false, takes: 20 });
});
afterEach(async () => {
  Object.assign(LIMITS, limits);
  await stopping(() => app?.h.close());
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

const ready = (a: App, steps?: string[], project = PLACE, again?: Again) =>
  a
    .ok<{ error?: string }>(a.alice, Ready, {
      project,
      ...(steps ? { steps } : {}),
      ...(again ? { again } : {}),
    })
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
    "build/_npm/esm.sh/d3.js": "export {};\n",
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

test("a file refused as busy is read once there is room", async () => {
  LIMITS.busyMs = 5;
  const names = Array.from({ length: 12 }, (_, i) => `f${i}.one`);
  const a = await site(Object.fromEntries(names.map((n) => [n, "x"])));
  await ready(a);
  expect(reader.refused).toBeGreaterThan(0);
  const read = await rows(a, CONTENT);
  for (const name of names) expect(read[name]).toEqual({ hash: expect.any(String), sections: 1 });
});

test("files refused as busy for long are all read, as long as some are", async () => {
  Object.assign(LIMITS, { busyMs: 5, busyFor: 150, batchMs: 50 });
  reader.takes = 60;
  const names = Array.from({ length: 10 }, (_, i) => `f${i}.one`);
  const a = await site(Object.fromEntries(names.map((n) => [n, "x"])));
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT)).sort()).toEqual(names);
  const { failures } = await a.ok<{ failures: unknown[] }>(a.alice, Failures, { project: PLACE });
  expect(failures).toEqual([]);
});

test("one given up leaves the others their time", async () => {
  Object.assign(LIMITS, { busyMs: 5, busyFor: 400 });
  reader.stuck = true;
  const names = Array.from({ length: 12 }, (_, i) => `f${i}.one`);
  const a = await site(Object.fromEntries(names.map((n) => [n, "x"])));
  const done = ready(a);
  await until(async () => reader.refused > 0);
  await new Promise((next) => setTimeout(next, 500));
  reader.stuck = false;
  await done;
  expect(Object.keys(await rows(a, CONTENT)).length).toBeGreaterThanOrEqual(names.length - 2);
});

test("files left for the next batch are not among those that failed", async () => {
  Object.assign(LIMITS, { busyMs: 5, batchMs: 50 });
  reader.takes = 60;
  const names = Array.from({ length: 12 }, (_, i) => `f${i}.one`);
  const a = await site(Object.fromEntries(names.map((n) => [n, "x"])));
  let read = false;
  const done = ready(a).then(() => {
    read = true;
  });
  const failed = new Set<string>();
  while (!read) {
    const { failures } = await a.ok<{ failures: { path: string }[] }>(a.alice, Failures, {
      project: PLACE,
    });
    for (const { path } of failures) failed.add(path);
    await new Promise((next) => setTimeout(next, 1));
  }
  await done;
  expect([...failed]).toEqual([]);
});

test("files read one at a time are written as they come, not all at the end", async () => {
  Object.assign(LIMITS, { busyMs: 5, batchMs: 50 });
  reader.takes = 60;
  const names = Array.from({ length: 16 }, (_, i) => `f${i}.one`);
  const a = await site(Object.fromEntries(names.map((n) => [n, "x"])));
  const done = ready(a);
  let some = 0;
  await until(async () => {
    some = Object.keys(await rows(a, CONTENT)).length;
    return some > 0;
  });
  expect(some).toBeLessThan(names.length);
  await done;
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(names.length);
});

const par = (n: number) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${10 + i}.par`, "x"]));
const failed = async (a: App) =>
  (
    await a.ok<{ failures: { path: string; error: string }[] }>(a.alice, Failures, {
      project: PLACE,
    })
  ).failures;

test("files are read several at once, up to a maximum, the next one as soon as one ends", async () => {
  many.hangs.add("f10.par");
  LIMITS.fileMs = 1500;
  const a = await site(par(40));
  const done = ready(a);
  // the one that does not end keeps its place only: all the others are read, and written
  await until(async () => Object.keys(await rows(a, CONTENT)).length === 39);
  expect(many.started.length).toBe(40);
  expect(many.reads).toBe(1);
  expect(many.most).toBe(LIMITS.parallel);
  await done;
  expect(await failed(a)).toEqual([
    expect.objectContaining({ path: "f10.par", error: expect.stringContaining("not read in") }),
  ]);
});

test("a file that fails stops none of the others", async () => {
  for (const name of ["f10.par", "f20.par", "f49.par"]) many.fails.add(name);
  const a = await site(par(40));
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(37);
  expect((await failed(a)).map(({ path }) => path)).toEqual(["f10.par", "f20.par", "f49.par"]);
});

test("a step of the job ends in time, whatever it waits for, and the job goes on", async () => {
  Object.assign(LIMITS, { budgetMs: 0, stepMs: 100, fileMs: 1500 });
  many.hangs.add("f10.par");
  const a = await site(par(6));
  void a.run(a.alice, Ready, { project: PLACE }).catch(() => {});
  const jobs = async () => (await a.ok<{ jobs: JobInfo[] }>(a.alice, ListJobs, {})).jobs;
  await until(async () => (await jobs()).some((j) => j.status === "running"));
  const at = Date.now();
  expect(await a.ok(a.alice, JobStep, { project: PLACE })).toMatchObject({ done: false });
  expect(Date.now() - at).toBeLessThan(1000);
  await until(async () => (await jobs())[0]?.status === "complete", 20_000);
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(5);
});

test("a storage that does not answer fails no file, and the job reads them when it is back", async () => {
  Object.assign(LIMITS, { stepMs: 100, awayMs: 50 });
  let away = false;
  const { stats } = FilesRpcClient.prototype;
  const asked = vi.spyOn(FilesRpcClient.prototype, "stats").mockImplementation(function (
    this: FilesRpcClient,
    ...args
  ) {
    if (away) return Promise.reject(new Error("The computer is gone"));
    return stats.apply(this, args);
  });
  try {
    many.takes = 50;
    const files = Object.keys(par(20));
    const a = await site(par(20));
    void a.run(a.alice, Ready, { project: PLACE }).catch(() => {});
    await until(async () => many.started.length >= 4);
    away = true;
    for (const name of files) many.fails.add(name);
    const jobs = async () => (await a.ok<{ jobs: JobInfo[] }>(a.alice, ListJobs, {})).jobs;
    await until(async () => (await jobs()).some((j) => j.status === "running"));
    await new Promise((r) => setTimeout(r, 500));
    expect(Object.keys(await rows(a, CONTENT)).length).toBeLessThan(20);
    many.fails.clear();
    away = false;
    await until(async () => (await jobs())[0]?.status === "complete", 20_000);
    expect(Object.keys(await rows(a, CONTENT))).toHaveLength(20);
    expect(await failed(a)).toEqual([]);
  } finally {
    asked.mockRestore();
  }
}, 60_000);

test("a file that ends the host is found, tried alone, and set aside; a change tries it again", async () => {
  many.hangs.add("f12.par");
  const a = await site(par(8), mkdtempSync(join(tmpdir(), "chain-deadly-")));
  /** The host ends while the file is read. */
  const end = async () => {
    many.started.length = 0;
    void a.run(a.alice, Ready, { project: PLACE }).catch(() => {});
    await until(async () => many.started.includes("f12.par"), 30_000);
    hostEnded();
    await stopping(a.restart);
  };
  await end();
  await end();
  // the others were read before it, and it was alone
  expect(many.started.at(-1)).toBe("f12.par");
  await end();
  many.started.length = 0;
  await ready(a);
  expect(many.started).not.toContain("f12.par");
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(7);
  expect(await failed(a)).toEqual([
    expect.objectContaining({
      path: "f12.par",
      error: expect.stringContaining("ended the server"),
    }),
  ]);
  // it stays aside in the next wakes
  await stopping(a.restart);
  await ready(a);
  expect(many.started).not.toContain("f12.par");
  many.hangs.clear();
  await a.write(a.alice, `${SITE}/f12.par`, "another text");
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(8);
}, 30_000);

test("the file suspected is deleted while it is read alone: the others are read", async () => {
  LIMITS.batchMs = 300;
  const names = ["f10.par", "f11.par", "f12.par", "f13.par"];
  for (const name of names) many.hangs.add(name);
  const a = await site(par(4), mkdtempSync(join(tmpdir(), "chain-gone-")));
  void a.run(a.alice, Ready, { project: PLACE }).catch(() => {});
  await until(async () => many.started.length === 4);
  hostEnded();
  await stopping(a.restart);
  many.started.length = 0;
  many.hangs.clear();
  many.takes = 400;
  const done = ready(a);
  await until(async () => many.started.length === 1);
  await a.ok(a.alice, Delete, { uri: `${SITE}/${many.started[0]}`, confirm: false });
  await done;
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(3);
}, 60_000);

test("one that stays busy fails, and is read in the next wake", async () => {
  Object.assign(LIMITS, { busyMs: 5, busyFor: 50 });
  reader.stuck = true;
  const a = await site({ "f.one": "x" }, mkdtempSync(join(tmpdir(), "chain-busy-")));
  await ready(a);
  expect(await rows(a, CONTENT)).toEqual({});
  const { failures } = await a.ok<{ failures: unknown[] }>(a.alice, Failures, { project: PLACE });
  expect(failures).toEqual([expect.objectContaining({ path: "f.one" })]);
  reader.stuck = false;
  await stopping(a.restart);
  await ready(a);
  expect(await rows(a, CONTENT)).toEqual({ "f.one": { hash: expect.any(String), sections: 1 } });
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
  await ready(a);
});

test("a wait for some steps is not held up by a slower one", async () => {
  const a = await site({ "a.md": "# A\n\none\n" });
  let open = () => {};
  gate.open = new Promise<void>((r) => {
    open = r;
  });
  await ready(a, [WORDS]);
  expect(ran).toEqual(["words a.md"]);
  // nor is who reads the rows
  expect(Object.keys(await rows(a, "words"))).toEqual(["a.md"]);
  expect(await a.ok(a.alice, Failures, { project: PLACE })).toEqual({ failures: [] });
  open();
  await ready(a, [LETTERS]);
  expect(ran).toEqual(["words a.md", "letters a.md"]);
});

test("a slow step's small batches let a change through between them", async () => {
  gate.batch = 1;
  const names = ["a", "b", "c", "d", "e", "f"].map((n) => `${n}.md`);
  const a = await site(Object.fromEntries(names.map((n) => [n, `# ${n}\n`])));
  let open = () => {};
  gate.open = new Promise<void>((r) => {
    open = r;
  });
  await ready(a, [WORDS]);
  // the first "letters" runs, and waits; a file changes meanwhile
  ran.length = 0;
  await a.write(a.alice, `${SITE}/f.md`, "# f\n\nmore\n");
  const words = ready(a, [WORDS]);
  open();
  await words;
  await ready(a);
  const letters = (r: string) => r.startsWith("letters");
  expect(ran.filter((r) => !letters(r))).toEqual(["words f.md"]);
  // one or two of them, whether the change came before the second began
  expect(ran.indexOf("words f.md")).toBeLessThanOrEqual(2);
  expect(ran.filter(letters)).toHaveLength(6);
});

const slow = (n: number) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${10 + i}.one`, "x"]));
/** How many of the slow files were read when the next steps had the note `path`. */
async function readBefore(a: App, path: string): Promise<number> {
  await until(async () => path in (await rows(a, "words")));
  return Object.keys(await rows(a, CONTENT)).filter((f) => f.endsWith(".one")).length;
}

test("a file changed while many slow ones are read goes through every step before them", async () => {
  reader.takes = 100;
  const a = await site({ ...slow(20), "z.md": "# Z\n" });
  const done = ready(a);
  await until(async () => reader.reads > 0);
  await a.write(a.alice, `${SITE}/z.md`, "# Z\n\nchanged\n");
  expect(await readBefore(a, "z.md")).toBeLessThan(12);
  // and one that is new
  await a.write(a.alice, `${SITE}/zz.md`, "# New\n");
  expect(await readBefore(a, "zz.md")).toBeLessThan(20);
  await done;
  await ready(a);
  expect(Object.keys(await rows(a, "words"))).toHaveLength(22);
  expect(await rows(a, "letters")).toEqual(
    Object.fromEntries(Object.keys(await rows(a, "words")).map((p) => [p, expect.any(Number)])),
  );
});

test("the last one changed comes first, however many changed before it", async () => {
  reader.takes = 60;
  const a = await site({ "a.md": "# A\n" });
  await ready(a);
  for (const path of Object.keys(slow(40))) await a.write(a.alice, `${SITE}/${path}`, "x");
  await a.write(a.alice, `${SITE}/z.md`, "# Z\n");
  expect(await readBefore(a, "z.md")).toBeLessThan(35);
  await ready(a);
  expect(Object.keys(await rows(a, "words"))).toHaveLength(42);
});

test("a file changed before many slow ones does not wait for them", async () => {
  Object.assign(LIMITS, { busyMs: 5 });
  reader.takes = 60;
  const a = await site({ "a.md": "# A\n" });
  await ready(a);
  await a.write(a.alice, `${SITE}/z.md`, "# Z\n");
  for (const path of Object.keys(slow(20))) await a.write(a.alice, `${SITE}/${path}`, "x");
  expect(await readBefore(a, "z.md")).toBeLessThan(12);
  await ready(a);
  expect(Object.keys(await rows(a, "words"))).toHaveLength(22);
});

test("a file saved again and again leaves the others their turn, and is not waited for", async () => {
  many.takes = 40;
  const a = await site({ "a.md": "# A\n", "b.md": "# B\n", "log.par": "0" });
  // it is saved each time while it is read: there is always something to do on it
  let saving = true;
  const saves = (async () => {
    for (let n = 1; saving; n++) {
      const reads = many.started.length;
      await a.write(a.alice, `${SITE}/log.par`, `${n}`);
      await until(async () => !saving || many.started.length > reads);
    }
  })();
  try {
    const late = new Promise((_, no) => setTimeout(() => no(new Error("still waiting")), 8000));
    await Promise.race([ready(a, [WORDS]), late]);
    expect(Object.keys(await rows(a, "words"))).toEqual(expect.arrayContaining(["a.md", "b.md"]));
  } finally {
    saving = false;
    await saves;
  }
  await ready(a);
  expect(Object.keys(await rows(a, "letters")).sort()).toEqual(["a.md", "b.md", "log.par"]);
}, 30_000);

test("a slow step of a file just changed comes after the quick steps of the others", async () => {
  gate.batch = 1;
  reader.takes = 30;
  const a = await site(slow(10));
  const done = ready(a);
  await until(async () => reader.reads > 0);
  await a.write(a.alice, `${SITE}/z.md`, "# Z\n");
  await done;
  await ready(a);
  const letters = ran.findIndex((r) => r.startsWith("letters"));
  expect(ran.slice(0, letters)).toHaveLength(11);
  expect(ran.slice(0, letters)).toContain("words z.md");
  // there it goes before them
  expect(ran[letters]).toBe("letters z.md");
});

test("a file changes while a slow step waits, after a step before that one was turned off", async () => {
  Object.assign(gate, { batch: 1, between: true });
  const names = ["a", "b", "c", "d", "e", "f"].map((n) => `${n}.md`);
  const a = await site(Object.fromEntries(names.map((n) => [n, `# ${n}\n`])));
  let open = () => {};
  gate.open = new Promise<void>((r) => {
    open = r;
  });
  await ready(a, [WORDS]);
  gate.between = false;
  await a.ok(a.alice, Refresh, {});
  await a.write(a.alice, `${SITE}/f.md`, "# f\n\nmore\n");
  open();
  await ready(a);
  expect(Object.keys(await rows(a, "letters"))).toEqual(names);
  // each once, but the one that changed, or ran as the steps changed
  expect(ran.filter((r) => r.startsWith("letters")).length).toBeLessThanOrEqual(8);
}, 15_000);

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
  // whatever is asked of it
  const refusal = async (project: string, command: { id: string }, args: object) => {
    const r = await a.run(a.bob, command, { project, ...args });
    return [r.status, r.error?.replaceAll(project, "…").replace(/\b[0-9a-f]{8}$/, "…")];
  };
  for (const [command, args] of [
    [Rows, { collection: CONTENT }],
    [Failures, {}],
    [Read, { path: "a.md" }],
  ] as const)
    expect(await refusal(PLACE, command, args)).toEqual(await refusal("w/none", command, args));
});

test("a name that an address would read otherwise is read, and hidden, as it is", async () => {
  const a = await site({});
  const names = ["C%23 notes.md", "100%25 done.md", "why%3F.md", "c%23/secret.md"];
  for (const name of names) await a.write(a.alice, `${SITE}/${name}`, `# ${name}\n`);
  // the engine's own characters: this one is left out, and stops no other
  await a.write(a.alice, `${SITE}/a%01.md`, "# A\n");
  await a.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/c%23`, mode: "hidden", user: "bob" },
  ]);
  await ready(a);
  const seen = ["100% done.md", "C# notes.md", "why?.md"];
  expect(Object.keys(await rows(a, "words"))).toEqual([...seen, "c#/secret.md"].sort());
  expect((await read(a, "C# notes.md")).sections?.[0]?.title).toBe("C%23 notes.md");
  expect(Object.keys(await rows(a, "sources", a.bob))).toEqual(seen);
  expect(await read(a, "c#/secret.md", a.bob)).toEqual({});
  // and a change of one is followed
  await a.write(a.alice, `${SITE}/C%23 notes.md`, "# Changed\n");
  await ready(a);
  expect((await read(a, "C# notes.md")).sections?.[0]?.title).toBe("Changed");
});

test("a project renamed or deleted: its files follow, and nothing of the old one is kept", async () => {
  const a = await site({ "a.md": "# A\n" }, mkdtempSync(join(tmpdir(), "chain-")));
  await ready(a);
  await ready(a, undefined, "w");
  expect(await rows(a, CONTENT, a.alice, "w")).toEqual({});
  await a.ok(a.alice, Rename, { uri: SITE, name: "blog" });
  await ready(a, undefined, "w/blog");
  await ready(a, undefined, "w");
  expect(Object.keys(await rows(a, CONTENT, a.alice, "w/blog"))).toEqual(["a.md"]);
  expect(await rows(a, CONTENT, a.alice, "w")).toEqual({});
  const kept = async () => (await a.ok<{ places: string[] }>(a.alice, Kept, {})).places;
  await until(async () => !(await kept()).includes(SITE));
  expect(await kept()).toEqual(["resource://w", "resource://w/blog"]);
  // one that went while nobody used the chain: at its next use
  await stopping(a.restart);
  await a.ok(a.alice, Delete, { uri: "resource://w/blog", confirm: false });
  await ready(a, undefined, "w");
  expect(await kept()).toEqual(["resource://w"]);
});

test("those who listen hear of the projects they see", async () => {
  const a = await site({ "a.md": "# A\n" });
  await a.h.api("runtime", "alice/build", "setRules", [
    { path: SITE, mode: "hidden", user: "bob" },
  ]);
  await a.write(a.alice, "resource://w/loose.md", "# Loose\n");
  await a.ok(a.bob, Listen, {});
  await ready(a);
  await ready(a, undefined, "w");
  expect(new Set(heard)).toEqual(new Set(["resource://w"]));
  await a.ok(a.alice, Listen, {});
  await a.write(a.alice, `${SITE}/a.md`, "# B\n");
  await ready(a);
  expect(heard).toContain(SITE);
});

test("products written without their rows are made again, though the file is back as it was", async () => {
  const a = await site({ "a.md": "# A\n\none\n" });
  await ready(a);
  // the pieces reach the disk, their rows do not
  const { commit } = FilesKV.prototype;
  const failing = vi.spyOn(FilesKV.prototype, "commit").mockImplementation(function (
    this: FilesKV,
    writes,
  ) {
    if (!writes.some(({ key }) => key.startsWith("r\u0001pieces")))
      return commit.call(this, writes);
    failing.mockRestore();
    throw new Error("The disk is full");
  });
  await a.write(a.alice, `${SITE}/a.md`, "# A\n\ntwo\n");
  const failed = await a.ok<{ error?: string }>(a.alice, Ready, { project: PLACE });
  expect(failed.error).toBe("The disk is full");
  await a.write(a.alice, `${SITE}/a.md`, "# A\n\none\n");
  await ready(a);
  expect((await read(a, "a.md")).pieces?.[0]?.text).toContain("one");
});

test("a replaced workspace answers who still asks, and leaves its job to the next one", async () => {
  const a = await site({ "a.md": "# A\n" });
  expect(await a.ok(a.alice, Replaced, { project: PLACE })).toEqual({
    error: "The workspace is replaced",
    done: false,
  });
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
  await stopping(a.restart);
  await a.write(a.alice, `${SITE}/b.md`, "# B\n\nmore\n");
  await ready(a);
  expect(ran).toEqual(["words b.md", "letters b.md"]);
  ran.length = 0;
  stored.clear();
  gate.version = "2";
  await stopping(a.restart);
  await ready(a);
  expect(ran).toEqual(["words a.md", "words b.md"]);
  // what the old version kept is gone
  expect(stored).not.toContain("v1");
  expect(stored).toContain("v2");
});

test("more files than a place holds: the first are kept, and those that go make room", async () => {
  LIMITS.files = 2;
  const a = await site({ "a.md": "# A\n", "b.md": "# B\n", "c.md": "# C\n" });
  await ready(a);
  const kept = Object.keys(await rows(a, CONTENT));
  expect(kept).toHaveLength(2);
  // a scan that stops early removes none of those it did not come to
  LIMITS.rescanMs = 0;
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT))).toEqual(kept);
  await a.ok(a.alice, Delete, { uri: `${SITE}/${kept[0]}`, confirm: false });
  await ready(a);
  expect(Object.keys(await rows(a, CONTENT))).toHaveLength(2);
});

test("files that never have text take no room of the others, and are not opened", async () => {
  LIMITS.files = 1;
  const a = await site({ "a.png": "text", "b.zip": "text", "c.md": "# C\n", "d.md": "# D\n" });
  await ready(a);
  const content = await rows(a, CONTENT);
  expect(content).toMatchObject({ "a.png": { unread: "not-text" }, "b.zip": {} });
  expect(Object.keys(content)).toHaveLength(3);
  const state = () =>
    a.ok<{ scanned?: number; partial: boolean }>(a.alice, State, { project: PLACE });
  expect(await state()).toEqual({
    scanned: expect.any(Number),
    partial: true,
    working: expect.any(Boolean),
  });
  LIMITS.files = 10;
  await ready(a, undefined, PLACE, {});
  expect(await state()).toMatchObject({ partial: false });
});

test("asked again, the files are looked at now; by force, every step runs on them", async () => {
  const a = await site({ "a/one.md": "# A\n", "b.md": "# B\n" });
  await ready(a);
  ran.length = 0;
  await ready(a, undefined, PLACE, {});
  expect(ran).toEqual([]);
  await ready(a, undefined, PLACE, { path: "a", force: true });
  expect(ran).toEqual(["words a/one.md", "letters a/one.md"]);
  ran.length = 0;
  await ready(a, [WORDS], PLACE, { force: true });
  expect(ran.slice(0, 2)).toEqual(["words a/one.md", "words b.md"]);
});

test("a step turned on again while its being off is taken up runs again", async () => {
  const a = await site({ "a.md": "# A\n" });
  await ready(a);
  ran.length = 0;
  const asked = new Promise<void>((done) => Object.assign(gate, { asked: done }));
  let answer = () => {};
  Object.assign(gate, { off: true, answers: new Promise<void>((done) => (answer = done)) });
  await a.ok(a.alice, Refresh, {});
  await asked;
  gate.off = false;
  await a.ok(a.alice, Refresh, {});
  answer();
  await until(async () => ran.includes("letters a.md"));
  expect(ran).toEqual(["letters a.md"]);
});

test("a step's new version, or a step turned off and on, is taken up while the runtime runs", async () => {
  const a = await site({ "a.md": "# A\n" });
  await ready(a);
  ran.length = 0;
  gate.version = "2";
  await a.ok(a.alice, Refresh, {});
  await ready(a);
  expect(ran).toEqual(["words a.md"]);
  gate.off = true;
  await a.ok(a.alice, Refresh, {});
  await a.write(a.alice, `${SITE}/b.md`, "# B\n");
  await ready(a);
  expect(ran).toEqual(["words a.md", "words b.md"]);
  // what it missed too
  gate.off = false;
  await a.ok(a.alice, Refresh, {});
  await ready(a);
  expect(ran.slice(2)).toEqual(["letters a.md", "letters b.md"]);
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

test("work left by a replaced workspace is taken up in a few writes, however much it is", async () => {
  const files = Object.fromEntries(
    Array.from({ length: 200 }, (_, i) => [`f${i}.md`, `# F${i}\n`]),
  );
  const a = await site(files, mkdtempSync(join(tmpdir(), "chain-")));
  gate.delay = 20;
  void a.run(a.alice, Ready, { project: PLACE }).catch(() => {});
  await until(async () => ran.some((r) => r.startsWith("words")), 30_000);
  await a.h.api("runtime", "alice/build", "install", extra.id);
  gate.delay = 0;
  const left = 200 - ran.filter((r) => r.startsWith("letters")).length;
  expect(left).toBeGreaterThan(100);
  const commits = vi.spyOn(FilesKV.prototype, "commit");
  await ready(a);
  const count = commits.mock.calls.length;
  commits.mockRestore();
  expect(count).toBeLessThan(left);
  expect(Object.keys(await rows(a, "letters"))).toHaveLength(200);
}, 120_000);

test("long work goes on as the runtime's job, and ends after a restart of the host", async () => {
  Object.assign(LIMITS, { budgetMs: 0, stepMs: 50 });
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`f${i}.md`, `# F${i}\n`]));
  const a = await site(files, mkdtempSync(join(tmpdir(), "chain-")));
  gate.delay = 100;
  void a.run(a.alice, Ready, { project: PLACE }).catch(() => {});
  const jobs = async () =>
    (await a.ok<{ jobs: JobInfo[] }>(a.alice, ListJobs, {})).jobs.filter((j) => j.fragment === ID);
  await until(async () => ran.some((r) => r.startsWith("words")) && (await jobs()).length === 1);
  expect((await jobs())[0]).toMatchObject({ starter: "", title: "Read the files of site" });
  await stopping(a.restart);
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

test("steps that change while a project is first opened are asked for again", async () => {
  const a = await site({ "a.md": "one two" });
  gate.off = true;
  let answer = () => {};
  gate.answers = new Promise((r) => {
    answer = r;
  });
  const asked = new Promise<void>((r) => {
    gate.asked = r;
  });
  const first = ready(a);
  await asked;
  // "letters" said that it is off, and the project is not open yet
  gate.off = false;
  await a.ok(a.alice, Refresh, {});
  answer();
  await first;
  await until(async () => "a.md" in (await rows(a, "letters")));
});
