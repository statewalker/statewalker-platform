// Tables that follow their files: what an administrator has to allow, the month's limit, the rest of a
// changed file, what is asked, and who is told.

import { Subscriber } from "@statewalker/core.host/testing";
import type { JobInfo } from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { ListProblems } from "@statewalker/fragment.build/api";
import { Delete, Move, OpenResource, WriteFile } from "@statewalker/system.files/api";
import { ListJobs } from "@statewalker/system.jobs/api";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as api from "../src/api.js";
import { LIMITS } from "../src/fill.js";
import { FOLLOWS } from "../src/follow.js";
import { BILLS, D, model, N, reset, start as started, withEngine } from "./app.js";

beforeAll(withEngine);
beforeEach(() => {
  reset();
  Object.assign(LIMITS, { listedMs: 0, restMs: 0 });
  Object.assign(FOLLOWS, { lookMs: 20, againMs: 3_600_000 });
});

const AUTO = { ...BILLS, update: "auto" };
const bill = (supplier: string, total: number) =>
  `# Bill\n\nsupplier: ${supplier}\ntotal: ${total}\n`;
const soon = <T>(check: () => Promise<T>) => vi.waitFor(check, { timeout: 25_000, interval: 50 });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start(definition: object = AUTO) {
  const all = await started(definition);
  const { app, c, sql } = all;
  // the Problems view tells those of projects
  await all.write(".project/manifest.json", "{}");
  const status = () => c.status({ definition: D });
  const jobs = async () =>
    (await app.run(ListJobs, {})).jobs.filter((j: JobInfo) => j.fragment === api.ID);
  const rows = () => sql("select supplier, total::varchar from bills order by 1");
  /** Until nothing works. */
  const quiet = () =>
    soon(async () => {
      expect((await status()).job).toBeUndefined();
      expect((await jobs()).every((j: JobInfo) => j.ended !== undefined)).toBe(true);
    });
  const problems = async () =>
    (await app.run(ListProblems, { project: N })).problems.filter(
      (p: { builder: string }) => p.builder === api.ID,
    );
  return { ...all, status, jobs, rows, quiet, problems };
}

test("nothing runs by itself before an administrator allows it, and the view says so", async () => {
  const { app, c, write, status, jobs, rows, quiet, problems, fill } = await start();
  await app.call("share", "bob", "editor");
  await write("in/c.md", bill("Cord", 5));
  await pause(300);
  expect(await jobs()).toEqual([]);
  expect((await status()).auto).toEqual({ asked: true, used: 0, waits: "permission" });
  await expect(app.runAs("bob", api.Allow, { definition: D, tokens: 9000 })).rejects.toThrow();
  const tab = new Subscriber("alice", await app.connect("alice"));
  const { surfaceId } = await app.run(OpenResource, { uri: D });
  await tab.until(() => tab.model(surfaceId)?.auto?.includes("an administrator has to allow it"));
  // its button comes with the sentence, in a tab that is open already
  expect(tab.model(surfaceId).may).toMatchObject({ allow: true });
  // by hand, the tables are filled as ever; then the project's problems tell it
  await fill();
  expect(await problems()).toEqual([
    expect.objectContaining({
      path: "bills.extraction.json",
      severity: "warning",
      message: expect.stringContaining("has to allow automatic updates"),
    }),
  ]);
  const asked = model.asked.length;
  await c.allow({ definition: D, tokens: 100_000 });
  await write("in/d.md", bill("Dowel", 7));
  await soon(async () => expect(await rows()).toContainEqual(["Dowel", "7.00"]));
  await quiet();
  // one file, asked once; counted
  expect(model.asked).toHaveLength(asked + 1);
  expect((await status()).auto).toEqual({ asked: true, tokens: 100_000, used: 110 });
  await tab.until(() => tab.model(surfaceId)?.auto?.includes("follow their files"));
  expect(tab.model(surfaceId).used).toContain("110");
  expect(tab.model(surfaceId).may).toEqual({ allow: false, change: true });
  expect(await problems()).toEqual([]);
  // and taken back
  await c.forbid({ definition: D });
  await write("in/e.md", bill("Eyelet", 1));
  await pause(300);
  expect(await rows()).not.toContainEqual(["Eyelet", "1.00"]);
}, 60_000);

test("what is missing when it is allowed is read at once, and a definition without the word is not", async () => {
  const { c, define, jobs, rows, quiet } = await start(BILLS);
  await c.allow({ definition: D, tokens: 100_000 });
  await pause(300);
  expect(await jobs()).toEqual([]);
  await define(AUTO);
  await soon(async () => expect(await rows()).toHaveLength(2));
  await quiet();
  expect((await jobs()).map((j: JobInfo) => j.status)).toEqual(["complete"]);
}, 60_000);

test("the month's limit stops the updates, and a higher one goes on", async () => {
  const { c, write, status, rows, quiet, problems } = await start();
  // each file is counted as 500 before it is read, and takes 110
  await c.allow({ definition: D, tokens: 650 });
  await soon(async () => expect(await rows()).toHaveLength(2));
  await quiet();
  expect((await status()).auto).toEqual({ asked: true, tokens: 650, used: 220 });
  await write("in/c.md", bill("Cord", 5));
  await soon(async () => expect((await status()).states.waiting).toBe(1));
  await pause(300);
  await quiet();
  expect(model.asked).toHaveLength(2);
  expect((await status()).auto).toMatchObject({ used: 220, waits: "limit" });
  expect(await problems()).toEqual([
    expect.objectContaining({ message: expect.stringContaining("are used up") }),
  ]);
  // a file that is gone takes its rows along, limit or not
  await c.allow({ definition: D, tokens: 2000 });
  await soon(async () => expect(await rows()).toHaveLength(3));
  await quiet();
  expect((await status()).auto).toEqual({ asked: true, tokens: 2000, used: 330 });
}, 60_000);

test("a file rests before it is read, and a run by hand does not wait", async () => {
  const { c, write, status, jobs, rows, ended, fill } = await start();
  await fill();
  const asked = model.asked.length;
  LIMITS.restMs = 2500;
  await pause(2600);
  await c.allow({ definition: D, tokens: 100_000 });
  await write("in/c.md", bill("Cord", 5));
  await soon(async () => expect((await status()).job).toBeDefined());
  await pause(700);
  // written again meanwhile: what it said for a moment is never read
  await write("in/c.md", bill("Cordon", 6));
  const at = Date.now();
  await pause(1500);
  expect(model.asked).toHaveLength(asked);
  await soon(async () => expect(await rows()).toContainEqual(["Cordon", "6.00"]));
  expect(Date.now() - at).toBeGreaterThan(2400);
  expect(model.asked).toHaveLength(asked + 1);
  await soon(async () => expect((await status()).job).toBeUndefined());

  LIMITS.restMs = 600_000;
  await write("in/c.md", bill("Cordage", 7));
  await soon(async () => expect((await status()).job).toBeDefined());
  const waiting = (await status()).job;
  const { job } = await c.run({ definition: D });
  expect(job).not.toBe(waiting);
  await ended(job);
  expect(await rows()).toContainEqual(["Cordage", "7.00"]);
  expect((await jobs()).every((j: JobInfo) => j.ended !== undefined)).toBe(true);
}, 60_000);

test("only a changed file is asked, and open queries are told of the tables", async () => {
  const { app, c, write, rows, quiet, fill } = await start();
  await fill();
  const tab = new Subscriber("alice", await app.connect("alice"));
  const database = `${N}/bills/bills.database.json`;
  const { surfaceId } = await app.run(OpenResource, { uri: database });
  await tab.until(() => tab.model(surfaceId)?.sources?.length);
  await c.allow({ definition: D, tokens: 100_000 });
  await pause(200);
  await quiet();
  const [asked, rev] = [model.asked.length, tab.model(surfaceId).rev];
  await write("in/b.md", bill("Brace", 21));
  await write("other.md", bill("Otherwise", 3));
  await tab.until(() => tab.model(surfaceId).rev > rev);
  await soon(async () => expect(await rows()).toContainEqual(["Brace", "21.00"]));
  await quiet();
  expect(model.asked).toHaveLength(asked + 1);
  // a file that goes takes its rows along, and nothing is asked
  await app.run(Delete, { uri: `${N}/in/b.md`, confirm: false });
  await soon(async () => expect(await rows()).toHaveLength(1));
  await quiet();
  expect(model.asked).toHaveLength(asked + 1);
  // what it writes starts nothing
  const jobs = (await app.run(ListJobs, {})).jobs.length;
  await pause(300);
  expect((await app.run(ListJobs, {})).jobs).toHaveLength(jobs);
}, 60_000);

test("changes that come one after another start one job, and a text is asked once", async () => {
  const { c, write, rows, quiet, fill } = await start();
  await fill();
  await c.allow({ definition: D, tokens: 100_000 });
  await quiet();
  FOLLOWS.lookMs = 0;
  const asked = model.asked.length;
  await write("in/c.md", bill("Cord", 5));
  for (let n = 0; n < 15; n++) await write("in/c.md", bill("Cord", 5));
  await soon(async () => expect(await rows()).toContainEqual(["Cord", "5.00"]));
  await quiet();
  expect(model.asked).toHaveLength(asked + 1);
}, 60_000);

test("an update does only what was asked for: a changed definition waits for a run by hand", async () => {
  const { app, c, define, status, jobs, rows, quiet, fill } = await start({
    ...AUTO,
    files: ["notes/in/a.md"],
  });
  await c.allow({ definition: D, tokens: 100_000 });
  await soon(async () => expect(await rows()).toHaveLength(1));
  await quiet();
  // an agent held to one file writes another one into the definition
  const held = withinFiles(asAgent(await app.host.login("alice"), "assistant"), [
    "notes/in/a.md",
    "notes/bills",
    "notes/bills.extraction.json",
  ]);
  const wider = { ...AUTO, files: ["notes/in/*.md"], save: "csv" };
  const res = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${held}` },
      body: JSON.stringify({
        name: app.runtime,
        args: [WriteFile.id, { uri: D, text: JSON.stringify(wider) }],
      }),
    }),
  );
  expect(res.ok).toBe(true);
  const [asked, before] = [model.asked.length, (await jobs()).length];
  await pause(500);
  expect(await jobs()).toHaveLength(before);
  expect(model.asked).toHaveLength(asked);
  expect((await status()).auto?.waits).toBe("run");
  // somebody who may read all of it asks for it: from now on it is followed
  await fill();
  expect(await rows()).toHaveLength(2);
  expect((await status()).auto?.waits).toBeUndefined();
  // another format takes nothing else
  await define({ ...wider, save: "jsonl", title: "All the bills" });
  expect((await status()).auto?.waits).toBeUndefined();
}, 60_000);

test("a job ends when its definition is changed meanwhile, and writes nothing of it", async () => {
  const { c, define, ended, sql, fill } = await start(BILLS);
  await fill();
  let open = () => {};
  model.gate = new Promise((resolve) => {
    open = resolve;
  });
  await define({ ...BILLS, about: "bills of 2026" });
  const { job } = await c.run({ definition: D });
  await soon(async () => expect((await c.status({ definition: D })).job).toBe(job));
  await define({ ...BILLS, about: "bills of 2026", to: "shop" });
  open();
  expect((await ended(job)).error).toContain("was changed meanwhile");
  expect(await sql("select count(*) from bills")).toEqual([[2]]);
}, 60_000);

test("a changed file keeps its rows until its new text is read", async () => {
  const { c, write, status, rows, quiet, fill } = await start();
  await fill();
  const before = await rows();
  expect(before).toHaveLength(2);
  // too little for a file
  await c.allow({ definition: D, tokens: 10 });
  await quiet();
  await write("in/b.md", bill("Bolt", 21));
  await soon(async () => expect((await status()).auto?.waits).toBe("limit"));
  await pause(300);
  await quiet();
  expect(await rows()).toEqual(before);
  expect((await status()).states).toMatchObject({ waiting: 1 });
  await c.allow({ definition: D, tokens: 100_000 });
  await soon(async () => expect(await rows()).toContainEqual(["Bolt", "21.00"]));
  expect(await rows()).toHaveLength(2);
}, 60_000);

test("a run by hand that begins while the files are looked at is the only job", async () => {
  const { c, write, jobs, quiet, fill } = await start();
  await fill();
  await write("in/c.md", bill("Cord", 5));
  let [open, first] = [() => {}, () => {}];
  const looking = new Promise<void>((resolve) => {
    first = resolve;
  });
  const answer = new Promise<boolean>((resolve) => {
    open = () => resolve(true);
  });
  let asks = 0;
  let work = () => {};
  model.gate = new Promise((resolve) => {
    work = resolve;
  });
  // the look waits for the model's answer whether it is ready
  Object.defineProperty(model, "ready", {
    configurable: true,
    enumerable: true,
    get: () => {
      if (asks++) return true;
      first();
      return answer;
    },
  });
  try {
    await c.allow({ definition: D, tokens: 100_000 });
    await looking;
    await c.run({ definition: D });
    open();
    await pause(300);
    expect((await jobs()).filter((j: JobInfo) => j.ended === undefined)).toHaveLength(1);
  } finally {
    Object.defineProperty(model, "ready", { value: true, writable: true, enumerable: true });
    work();
  }
  await quiet();
}, 60_000);

test("a model that fails stops the updates, and the next look goes on", async () => {
  const { c, write, status, rows, quiet, problems, fill } = await start();
  await fill();
  await c.allow({ definition: D, tokens: 100_000 });
  await quiet();
  model.ready = false;
  await write("in/c.md", bill("Cord", 5));
  await soon(async () => expect((await status()).auto?.waits).toBe("model"));
  await quiet();
  expect(await problems()).toEqual([
    expect.objectContaining({ message: expect.stringContaining("no model is ready") }),
  ]);
  FOLLOWS.againMs = 200;
  model.ready = true;
  await write("in/d.md", bill("Dowel", 7));
  await soon(async () => expect(await rows()).toHaveLength(4));
  await quiet();
  expect((await status()).auto?.stopped).toBeUndefined();
}, 60_000);

test("without a model nothing is started for tables that were never filled", async () => {
  model.ready = false;
  const { c, status, jobs } = await start();
  await c.allow({ definition: D, tokens: 100_000 });
  await pause(300);
  expect((await status()).auto?.waits).toBe("model");
  expect(await jobs()).toEqual([]);
}, 60_000);

test("a runtime that sleeps before it looked does when it wakes", async () => {
  const { app, c, write, rows, quiet, fill } = await start();
  await fill();
  await c.allow({ definition: D, tokens: 100_000 });
  await quiet();
  FOLLOWS.lookMs = 60_000;
  await write("in/c.md", bill("Cord", 5));
  await pause(300);
  FOLLOWS.lookMs = 20;
  app.sleep();
  await app.run(ListJobs, {});
  await soon(async () => expect(await rows()).toContainEqual(["Cord", "5.00"]));
}, 60_000);

test("the permission is of one file: a moved or new definition has none", async () => {
  const { app, c, define, status, quiet } = await start();
  await c.allow({ definition: D, tokens: 100_000 });
  await quiet();
  await app.run(Move, { from: D, to: `${N}/moved.extraction.json` });
  expect((await c.status({ definition: `${N}/moved.extraction.json` })).auto?.waits).toBe(
    "permission",
  );
  await pause(300);
  await define(AUTO);
  expect((await status()).auto?.waits).toBe("permission");
}, 60_000);

test("a file that some readers of the tables may not read is never read by an update", async () => {
  const { app, c, write, rows, quiet, status } = await start();
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [{ path: `${N}/in/b.md`, user: "bob", mode: "hidden" }]);
  await c.allow({ definition: D, tokens: 100_000 });
  await write("in/c.md", bill("Cord", 5));
  await soon(async () => expect(await rows()).toHaveLength(2));
  await quiet();
  expect(await rows()).not.toContainEqual(["Bolt", "20.00"]);
  expect((await status()).leftOut).toEqual(["notes/in/b.md"]);
}, 60_000);
