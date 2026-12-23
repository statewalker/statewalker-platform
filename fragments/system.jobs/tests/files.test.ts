// The files a job works on (statewalker/statewalker-root#1074): their progress as the files
// fragment's `info` answers it, the job's title and the way to it only for those who see the job,
// nothing once it ends or while it waits for a person; and progress announced at a pace.

import type { JobEvent, Workspace } from "@statewalker/core.sdk";
import { FilesInfo } from "@statewalker/system.files/api";
import { afterEach, expect, test, vi } from "vitest";
import { CancelJob, type JobInfo, ListJobs, OpenJob } from "../src/api.js";
import { announceProgress, PACE, SILENT } from "../src/files.js";
import { filesTestApp, start, until } from "./app.js";
import { Go, StartWork, Terminate } from "./stand-in.js";

const FILE = "resource://notes/a.md";
const FOLDER = "resource://notes/docs";

let app: Awaited<ReturnType<typeof start>> | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await app?.h.close();
  app = undefined;
});

async function filesApp() {
  app = await start(filesTestApp);
  const { ok } = app;
  const progress = async (token: string, uri = FILE) =>
    (await ok<{ files: { progress?: object }[] }>(token, FilesInfo, { uris: [uri] })).files[0]
      ?.progress;
  const work = async (token: string, args: object) =>
    (await ok<{ job: string }>(token, StartWork, { title: "Export", steps: 4, ...args })).job;
  return { ...app, progress, work };
}

test("a job's files show how far it is, until it ends", async () => {
  const { alice, ok, progress, work } = await filesApp();
  const job = await work(alice, { gate: true, resources: [FILE, FOLDER] });
  const run = { title: "Show the job", command: OpenJob.id, args: { job } };
  expect(await progress(alice)).toEqual({ label: "Export", run });
  await ok(alice, Go, { job });
  await until(async () => "done" in ((await progress(alice)) ?? {}));
  expect(await progress(alice)).toEqual({ label: "Export", done: 1, total: 4, run });
  expect(await progress(alice, FOLDER)).toEqual({ label: "Export", done: 1, total: 4, run });
  expect(await progress(alice, "resource://notes/other.md")).toBeUndefined();
  await ok(alice, CancelJob, { job });
  await until(async () => (await progress(alice)) === undefined);
});

test("who does not see the job learns only that something works on the file", async () => {
  const { alice, bob, progress, work } = await filesApp();
  await work(alice, { gate: true, resources: [FILE] });
  expect(await progress(bob)).toEqual({ label: "In progress" });
});

test("a job waiting for a person's answer is not at work", async () => {
  const { alice, progress, work } = await filesApp();
  await work(alice, { gate: true, ask: "approval", resources: [FILE] });
  await until(async () => (await progress(alice)) === undefined);
});

test("a job that ended without telling leaves its files, once it was silent a while", async () => {
  const { alice, bob, ok, progress, work } = await filesApp();
  const job = await work(alice, { gate: true, resources: [FILE] });
  await until(
    async () => (await ok<{ jobs: JobInfo[] }>(alice, ListJobs)).jobs[0]?.status === "waiting",
  );
  await ok(alice, Terminate, { job });
  expect(await progress(bob)).toEqual({ label: "In progress" });
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + SILENT });
  // bob does not see the job, but asks about its file
  await until(async () => {
    vi.advanceTimersByTime(50);
    return (await progress(bob)) === undefined;
  }, 5_000);
});

test("progress is announced at most once per pace, for every file touched", () => {
  vi.useFakeTimers();
  const publish = vi.fn();
  const { heard, stop } = announceProgress({ publish } as unknown as Workspace);
  const event = (resources?: string[]) => ({ job: { resources } as JobInfo }) as JobEvent;
  heard(event());
  vi.advanceTimersByTime(PACE);
  expect(publish).not.toHaveBeenCalled();
  for (let i = 0; i < 40; i++) {
    heard(event([i % 2 ? FILE : FOLDER]));
    vi.advanceTimersByTime(PACE / 10);
  }
  vi.advanceTimersByTime(PACE);
  // four paces of events, and the last one told after them
  expect(publish.mock.calls.length).toBeLessThanOrEqual(6);
  expect(new Set(publish.mock.lastCall?.[1].uris)).toEqual(new Set([FILE, FOLDER]));
  heard(event([FILE]));
  stop();
  const told = publish.mock.calls.length;
  vi.advanceTimersByTime(PACE * 2);
  expect(publish.mock.calls.length).toBe(told);
});
