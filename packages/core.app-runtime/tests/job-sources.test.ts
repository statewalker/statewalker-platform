// The fragments' own jobs beside the index (statewalker/statewalker-root#885; jobs.ts
// `JobSources`): a source's jobs named `<fragment>:<id>`, listed, read and cancelled by the
// index's rules on the starter and agent it answers, after its own; its changes heard; a failing
// source left out; a removed or replaced source no longer heard.

import type { JobDetail, JobEvent, JobInfo, JobSource } from "@statewalker/core.kernel";
import { expect, test, vi } from "vitest";
import { type JobCaller, JobSources } from "../src/jobs.js";

type Own = Omit<JobInfo, "fragment">;

const job = (id: string, starter: string, more: Partial<Own> = {}): Own => ({
  id,
  workflow: "run",
  title: `run ${id}`,
  starter,
  status: "running",
  created: 1,
  updated: 1,
  ...more,
});

/** A source over `jobs`: what it was asked, as whom, and a way to tell its listeners. */
function sourceOf(fragment: string, jobs: Own[]) {
  const asked: { method: string; caller?: string; id?: string; since?: number }[] = [];
  const listeners = new Set<(e: { job: Own; ended?: boolean }) => void>();
  const source: JobSource = {
    fragment,
    list: async (o) => {
      asked.push({ method: "list", ...(o?.caller ? { caller: o.caller } : {}) });
      return jobs;
    },
    get: async (id, o) => {
      asked.push({ method: "get", id, since: o?.since ?? 0 });
      const found = jobs.find((j) => j.id === id);
      return found
        ? { ...found, log: [{ stamp: 1, at: 1, text: "started" }], stamp: 1 }
        : undefined;
    },
    cancel: async (id, o) => {
      asked.push({ method: "cancel", id, ...(o?.caller ? { caller: o.caller } : {}) });
      const found = jobs.find((j) => j.id === id) as Own;
      found.status = "cancelled";
      found.ended = 2;
      return found;
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const tell = (e: { job: Own; ended?: boolean }) => {
    for (const l of listeners) l(e);
  };
  return { source, asked, tell, listeners };
}

const alice: JobCaller = { user: "alice", level: "admin" };
const bob: JobCaller = { user: "bob", level: "write" };
const carol: JobCaller = { user: "carol", level: "write" };
const bobsAgent: JobCaller = { user: "bob", level: "write", agent: "assistant" };
const bobsOther: JobCaller = { user: "bob", level: "write", agent: "planner" };

test("a source's jobs are named by its fragment, and seen by their starter and admins only", async () => {
  const sources = new JobSources();
  const { source, asked } = sourceOf("fsm", [job("r1", "bob"), job("r2", "carol")]);
  sources.provide(source);
  const ids = async (who: JobCaller | undefined) =>
    (await sources.list(who ? `token-of-${who.user}` : undefined, who)).map((j) => j.id);
  expect(await ids(bob)).toEqual(["fsm:r1"]);
  expect(await ids(carol)).toEqual(["fsm:r2"]);
  expect(await ids(alice)).toEqual(["fsm:r1", "fsm:r2"]);
  expect(await ids(undefined)).toEqual(["fsm:r1", "fsm:r2"]);
  // the source is asked as the caller, and gives its fragment
  expect(asked[0]).toEqual({ method: "list", caller: "token-of-bob" });
  expect((await sources.list(undefined, bob))[0]).toMatchObject({
    fragment: "fsm",
    starter: "bob",
  });

  expect(sources.has("fsm:r1")).toBe(true);
  expect(sources.has("0c6b5c8e-6d1c-4f0e-9a43-0d2a1e0f3b7a")).toBe(false);
  expect(sources.has("other:r1")).toBe(false);
  const read: JobDetail = await sources.get("fsm:r1", "t", bob, 0);
  expect(read).toMatchObject({ id: "fsm:r1", fragment: "fsm", log: [{ text: "started" }] });
  // another member's job, or one the source does not hold: a 404, as for a missing one
  await expect(sources.get("fsm:r2", "t", bob)).rejects.toMatchObject({ status: 404 });
  await expect(sources.get("fsm:r9", "t", alice)).rejects.toMatchObject({ status: 404 });
});

test("a source's job is cancelled by its starter or an admin, by an agent only its own", async () => {
  const sources = new JobSources();
  const jobs = [job("r1", "bob"), job("r2", "bob", { agent: "assistant" }), job("r3", "bob")];
  const { source, asked } = sourceOf("fsm", jobs);
  sources.provide(source);
  await expect(sources.cancel("fsm:r1", "t", carol)).rejects.toMatchObject({ status: 404 });
  await expect(sources.cancel("fsm:r1", "t", bobsAgent)).rejects.toMatchObject({ status: 403 });
  await expect(sources.cancel("fsm:r2", "t", bobsOther)).rejects.toMatchObject({ status: 403 });
  expect(asked.filter((a) => a.method === "cancel")).toEqual([]);

  expect(await sources.cancel("fsm:r2", "agent-token", bobsAgent)).toMatchObject({
    id: "fsm:r2",
    fragment: "fsm",
    status: "cancelled",
  });
  expect(await sources.cancel("fsm:r1", "bob-token", bob)).toMatchObject({ status: "cancelled" });
  expect(await sources.cancel("fsm:r3", "alice-token", alice)).toMatchObject({
    status: "cancelled",
  });
  expect(asked.filter((a) => a.method === "cancel")).toEqual([
    { method: "cancel", id: "r2", caller: "agent-token" },
    { method: "cancel", id: "r1", caller: "bob-token" },
    { method: "cancel", id: "r3", caller: "alice-token" },
  ]);
  // an ended job stays as it ended: the source is not asked again
  expect(await sources.cancel("fsm:r1", "bob-token", bob)).toMatchObject({ status: "cancelled" });
  expect(asked.filter((a) => a.method === "cancel")).toHaveLength(3);
});

test("a source's changes are heard as the index names them; a removed or replaced one is not", async () => {
  const sources = new JobSources();
  const heard: JobEvent[] = [];
  sources.onChange((e) => heard.push(e));
  const first = sourceOf("fsm", [job("r1", "bob")]);
  const remove = sources.provide(first.source);
  first.tell({ job: job("r1", "bob", { status: "complete", ended: 3 }), ended: true });
  expect(heard).toEqual([
    {
      job: expect.objectContaining({ id: "fsm:r1", fragment: "fsm", status: "complete" }),
      ended: true,
    },
  ]);

  const second = sourceOf("fsm", [job("r2", "bob")]);
  sources.provide(second.source);
  first.tell({ job: job("r1", "bob") });
  expect(heard).toHaveLength(1);
  expect((await sources.list(undefined, undefined)).map((j) => j.id)).toEqual(["fsm:r2"]);
  // the first's removal leaves the second in place
  remove();
  expect(first.listeners.size).toBe(0);
  expect(sources.has("fsm:r2")).toBe(true);
  second.tell({ job: job("r2", "bob") });
  expect(heard).toHaveLength(2);
});

test("a source that fails to list is left out; a fragment's id names it", async () => {
  const sources = new JobSources();
  const failing: JobSource = {
    fragment: "broken",
    list: async () => {
      throw new Error("its instance is gone");
    },
    get: async () => undefined,
    cancel: async () => {
      throw new Error("never");
    },
  };
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  sources.provide(failing);
  sources.provide(sourceOf("fsm", [job("r1", "bob")]).source);
  expect((await sources.list(undefined, bob)).map((j) => j.id)).toEqual(["fsm:r1"]);
  expect(error).toHaveBeenCalled();
  error.mockRestore();
  expect(() => sources.provide({ ...failing, fragment: "a:b" })).toThrow(/Not a fragment's id/);
});

test("a source answering another job than the one asked answers nothing", async () => {
  const sources = new JobSources();
  const { source } = sourceOf("fsm", [job("r1", "bob"), job("r2", "bob")]);
  sources.provide({ ...source, get: async (_id, o) => source.get("r2", o) });
  await expect(sources.get("fsm:r1", "t", bob)).rejects.toMatchObject({ status: 404 });
  await expect(sources.cancel("fsm:r1", "t", bob)).rejects.toMatchObject({ status: 404 });
});

test("a source is kept under the owner the runtime names, whatever its fragment says later", async () => {
  const sources = new JobSources();
  const { source } = sourceOf("a", [job("r1", "bob")]);
  let reads = 0;
  Object.defineProperty(source, "fragment", { get: () => (reads++ ? "b" : "a") });
  sources.provide(source, "a");
  expect(sources.has("a:r1")).toBe(true);
  expect(sources.has("b:r1")).toBe(false);
  expect((await sources.list(undefined, undefined)).map((j) => [j.id, j.fragment])).toEqual([
    ["a:r1", "a"],
  ]);
});

test("a source's job waits on a person as it says: a kind the index knows, and none once ended", async () => {
  const jobs = [
    job("r1", "bob", { waitsOn: "request" }),
    job("r2", "bob", { waitsOn: "approval", status: "complete", ended: 2 }),
    job("r3", "bob", { waitsOn: "lunch" as never }),
  ];
  const { source, tell } = sourceOf("fsm", jobs);
  const sources = new JobSources();
  sources.provide(source);
  const heard: JobEvent[] = [];
  sources.onChange((e) => heard.push(e));
  const listed = await sources.list("t", bob);
  expect(listed.map((j) => [j.id, j.waitsOn])).toEqual([
    ["fsm:r1", "request"],
    ["fsm:r2", undefined],
    ["fsm:r3", undefined],
  ]);
  expect((await sources.get("fsm:r1", "t", bob)).waitsOn).toBe("request");
  tell({ job: { ...(jobs[0] as Own), waitsOn: undefined } });
  expect(heard[0]?.job.waitsOn).toBeUndefined();
});
