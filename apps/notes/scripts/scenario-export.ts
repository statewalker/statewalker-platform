// The notes' part of the cross-host scenario for the notes export as a job
// (statewalker/statewalker-root#881): notes-export, installed while a runtime runs, exports the
// notes as a job of alice's (its Workflow "export": a batch per step, with its progress and a log
// line); a restart while it pauses between batches does not stop it, nor runs a batch twice; she
// follows it through system.jobs, a reader catching up from the last stamp it read; a job that
// pauses is cancelled at once and keeps no export. Run by scenario.ts on every host.

import assert from "node:assert/strict";
import type { JobDetail, JobInfo } from "@statewalker/core.kernel";
import type { Api } from "@statewalker/devkit.app-shell.node/hosts";
import { AddNote } from "@statewalker/fragment.notes/api";
import { ID as EXPORT, ExportSlowly, ListExports } from "@statewalker/fragment.notes-export/api";
import { CancelJob, GetJob, ListJobs } from "@statewalker/system.jobs/api";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON, checked by the asserts
type Json = any;

const APP = "org.statewalker.app.notes";
const E = "alice/export";

export async function exportJobScenario({
  api,
  restart,
  host,
  log,
}: {
  api: Api;
  restart: () => Promise<unknown>;
  /** The host's name: under wrangler dev a Workflow does not resume after a restart
   * (statewalker-platform#442), so there the job runs without one. */
  host?: string;
  log: (line: string) => void;
}) {
  const rt = (method: string, ...args: unknown[]) => api("runtime", E, method, ...args);
  const run = (command: { id: string }, args: object = {}) =>
    rt("run", command.id, args) as Promise<Json>;
  const job = (id: string, since?: number) =>
    run(GetJob, since == null ? { job: id } : { job: id, since }) as Promise<JobDetail>;
  /** Waits until job `id` holds `check` (every 100 ms, 60 s at most). */
  const until = async (id: string, check: (j: JobDetail) => boolean) => {
    for (const end = Date.now() + 60_000; Date.now() < end; ) {
      const now = await job(id);
      if (check(now)) return now;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`job ${id}: ${JSON.stringify(await job(id))}`);
  };
  const texts = (j: JobDetail) => j.log.map((l) => l.text);

  await rt("create", { id: E, owner: "alice", application: APP });
  await rt("install", EXPORT);
  for (const text of ["one", "two", "three"]) await run(AddNote, { text });

  const { job: id } = await run(ExportSlowly, { batch: 1, delay_ms: 1500 });
  await until(id, (j) => (j.progress?.done ?? 0) >= 1);
  if (host !== "cloudflare") await restart();
  // complete, and its run's last report read (statewalker-platform#450)
  const done = await until(id, (j) => j.status === "complete" && j.output !== undefined);
  assert.deepEqual(texts(done), [
    "Notes 1 to 1 of 3",
    "Notes 2 to 2 of 3",
    "Notes 3 to 3 of 3",
    "Exported 3 notes",
  ]);
  assert.deepEqual(done.progress, { done: 3, total: 3 });
  const { exports } = await run(ListExports);
  assert.deepEqual(
    exports.map((e: Json) => e.notes.map((n: Json) => n.text)),
    [["one", "two", "three"]],
  );
  assert.deepEqual(done.output, { id: exports[0].id, count: 3, version: exports[0].version });
  log(
    host === "cloudflare"
      ? "   exported 3 notes as a job, a batch per step (no restart under wrangler dev)"
      : "   exported 3 notes as a job, a batch per step, across a restart: no batch twice",
  );

  const third = done.log[2]?.stamp as number;
  assert.deepEqual(texts(await job(id, third)), ["Exported 3 notes"]);
  assert.deepEqual((await job(id, done.stamp)).log, []);
  log("   a reader catches up from the last stamp it read");

  const { job: paused } = await run(ExportSlowly, { batch: 1, delay_ms: 60_000 });
  await until(paused, (j) => j.status === "waiting" && (j.progress?.done ?? 0) >= 1);
  assert.equal(((await run(CancelJob, { job: paused })) as JobInfo).status, "cancelled");
  assert.equal((await job(paused)).status, "cancelled");
  assert.equal((await run(ListExports)).exports.length, 1);
  const { jobs } = (await run(ListJobs)) as { jobs: JobInfo[] };
  assert.deepEqual(
    jobs.map((j) => [j.title, j.starter, j.status]),
    [
      ["Export 3 notes", "alice", "cancelled"],
      ["Export 3 notes", "alice", "complete"],
    ],
  );
  log("   a job that pauses is cancelled at once, and keeps no export");
}
