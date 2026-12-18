// The notes export as a job (statewalker/statewalker-root#881; ADR jobs-as-workflows): what the old
// notes app's `export-slowly` did, on the platform's jobs. `export-slowly` starts the fragment's
// Workflow "export" as a job of its caller's: the notes as they were when it started, in batches,
// each batch a step that logs a line and reports its progress; a last step keeps the export, once.
// system.jobs lists it, follows it (a reader catches up from the last stamp it read) and cancels
// it; a restart while it pauses between batches does not stop it, nor run a batch twice; the
// Exports view's button starts one as its member's and opens their view of it, and lists the
// export once the job ends.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import type { JobInfo } from "@statewalker/core.kernel";
import { AddNote } from "@statewalker/fragment.notes/api";
import { CancelJob, ListJobs } from "@statewalker/system.jobs/api";
import { expect, test } from "vitest";
import { ExportSlowly, ListExports, ShowExports, VERSION } from "../src/api.js";
import { type Json, start } from "./app.js";

const texts = (detail: { log: { text: string }[] }) => detail.log.map((l) => l.text);

test("export-slowly exports the notes in batches, as a job of its caller's: progress, log, its export", async () => {
  const { run, job, ended } = await start(["a", "b", "c", "d", "e"]);
  const { job: id } = await run(ExportSlowly, { batch: 2 });
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  const { jobs } = (await run(ListJobs)) as { jobs: JobInfo[] };
  expect(jobs).toMatchObject([
    { id, fragment: "org.statewalker.notes-export", title: "Export 5 notes", starter: "alice" },
  ]);

  const done = await ended(id);
  expect(done.status).toBe("complete");
  expect(done.progress).toEqual({ done: 5, total: 5 });
  expect(texts(done)).toEqual([
    "Notes 1 to 2 of 5",
    "Notes 3 to 4 of 5",
    "Notes 5 to 5 of 5",
    "Exported 5 notes",
  ]);
  const { exports } = await run(ListExports);
  expect(exports).toHaveLength(1);
  expect(exports[0].version).toBe(VERSION);
  expect(exports[0].notes.map((n: Json) => n.text)).toEqual(["a", "b", "c", "d", "e"]);
  expect(done.output).toEqual({ id: exports[0].id, count: 5, version: VERSION });

  // a reader that read up to a stamp catches up with what came after it, and nothing more
  const third = done.log[2]?.stamp as number;
  expect(texts(await job(id, third))).toEqual(["Exported 5 notes"]);
  expect((await job(id, done.stamp)).log).toEqual([]);
}, 60_000);

test("a restart while it pauses between batches does not stop it; no batch runs twice, the notes are those it started with", async () => {
  const { app, run, until, ended } = await start(["a", "b", "c"]);
  const { job: id } = await run(ExportSlowly, { batch: 1, delay_ms: 800 });
  await until(id, (j) => (j.progress?.done ?? 0) >= 1);
  // a note added meanwhile is not in this export
  await run(AddNote, { text: "later" });
  app.sleep();
  const done = await ended(id);
  expect(done.status).toBe("complete");
  expect(texts(done)).toEqual([
    "Notes 1 to 1 of 3",
    "Notes 2 to 2 of 3",
    "Notes 3 to 3 of 3",
    "Exported 3 notes",
  ]);
  const { exports } = await run(ListExports);
  expect(exports.map((e: Json) => e.notes.map((n: Json) => n.text))).toEqual([["a", "b", "c"]]);
}, 60_000);

test("a cancelled export ends cancelled and keeps no export", async () => {
  const { run, until, ended } = await start(["a", "b"]);
  const { job: id } = await run(ExportSlowly, { batch: 1, delay_ms: 60_000 });
  await until(id, (j) => j.status === "waiting" && (j.progress?.done ?? 0) >= 1);
  expect(((await run(CancelJob, { job: id })) as JobInfo).status).toBe("cancelled");
  const done = await ended(id);
  expect(done.status).toBe("cancelled");
  expect(texts(done)).toEqual(["Notes 1 to 1 of 2"]);
  expect((await run(ListExports)).exports).toEqual([]);
}, 60_000);

test("export-slowly checks its input, and a reader may not start it", async () => {
  const { app, run } = await start(["a"]);
  await expect(run(ExportSlowly, { batch: 0 })).rejects.toThrow(/1 to 100/);
  await expect(run(ExportSlowly, { batch: 2.5 })).rejects.toThrow(/1 to 100/);
  await expect(run(ExportSlowly, { delay_ms: -1 })).rejects.toThrow(/0 to 60000/);
  await app.call("share", "carol", "read");
  await expect(app.runAs("carol", ExportSlowly, {})).rejects.toThrow(/may not/);
  expect((await run(ListJobs)).jobs).toEqual([]);
}, 60_000);

test("no notes: the job ends at once with an empty export", async () => {
  const { run, ended } = await start();
  const { job: id } = await run(ExportSlowly, {});
  const done = await ended(id);
  expect(done).toMatchObject({ status: "complete", title: "Export 0 notes" });
  expect(texts(done)).toEqual(["Exported 0 notes"]);
  expect((await run(ListExports)).exports.map((e: Json) => e.notes)).toEqual([[]]);
}, 60_000);

test("the Exports view's Export as a job starts one as its member's, opens their view of it, and lists its export once it ends", async () => {
  const { app, run, ended } = await start(["a", "b"]);
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowExports);
  await tab.until(() => tab.model(surfaceId)?.exportJob);
  expect(tab.model(surfaceId).exportJob).toBe("Export as a job");
  expect(await tab.act(surfaceId, "exportJob")).toEqual({ ok: true });
  const { jobs } = (await run(ListJobs)) as { jobs: JobInfo[] };
  expect(jobs).toMatchObject([{ title: "Export 2 notes", starter: "alice" }]);
  const id = jobs[0]?.id as string;
  // alice's view of the job (system.jobs'): its progress, its log and Cancel
  await tab.until(() => tab.model(`job-alice:${id}`)?.job);
  await ended(id);
  await tab.until(() => JSON.stringify(tab.model(surfaceId)?.exports ?? []).includes("2 notes"));
}, 60_000);
