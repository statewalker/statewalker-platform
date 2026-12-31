// The notes-export fragment's test application for its jobs (statewalker/statewalker-root#881): the
// fragment, what it requires (org.statewalker.notes, system.l10n; the runtime's Views and Jobs)
// and system.jobs, which lists, follows and cancels a job, with system.workbench, which it
// requires, in the Node host (CellB in process, its Workflows on workerd's engine). Every call goes
// through the runtime's command API at the edge, signed in, as a page or an agent calls it. alice
// owns the runtime; carol, when a test shares it, reads it.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { type AnyFragment, type JobDetail, jobEnded, withServer } from "@statewalker/core.sdk";
import notesRuntime from "@statewalker/fragment.notes";
import { AddNote } from "@statewalker/fragment.notes/api";
import notesPackage from "@statewalker/fragment.notes/package.json" with { type: "json" };
import { server as notesServer } from "@statewalker/fragment.notes/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

/** The notes fragment, its runtime half paired with its server part. */
export const notes = withServer(notesRuntime, notesServer, { version: notesPackage.version });
/** The files, where an export becomes one. */
export const files = withServer(filesRuntime, filesServer);
/** This fragment, its runtime half and server part paired from its package's entries. */
export const notesExport = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
export type Json = any;

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, jobs, notes, notesExport];

type TestApplication = Awaited<ReturnType<typeof testApplication>>;

/** What a test drives: the runtime, its commands as alice, her reads of a job. */
export interface Started {
  app: Pick<TestApplication, "call" | "runAs" | "sleep"> & {
    connect: () => ReturnType<TestApplication["connect"]>;
  };
  run: (command: { id: string }, args?: object) => Promise<Json>;
  job: (id: string, since?: number) => Promise<JobDetail>;
  until: (id: string, check: (job: JobDetail) => boolean) => Promise<JobDetail>;
  ended: (id: string) => Promise<JobDetail>;
}

/** A runtime of the test application, owned by alice, holding the notes `texts`. */
export async function start(texts: string[] = []): Promise<Started> {
  const app = await testApplication(FRAGMENTS, { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  for (const text of texts) await run(AddNote, { text });
  /** The job as alice reads it. */
  const job = (id: string, since?: number): Promise<JobDetail> =>
    run(GetJob, since == null ? { job: id } : { job: id, since });
  /** Waits until job `id` holds `check` (every 50 ms, 30 s at most); the job then. */
  const until = async (id: string, check: (job: JobDetail) => boolean): Promise<JobDetail> => {
    for (const end = Date.now() + 30_000; Date.now() < end; ) {
      const now = await job(id);
      if (check(now)) return now;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`job ${id} never held ${check}: ${JSON.stringify(await job(id))}`);
  };
  /** Waits until job `id` ends; the job then, with every report of its run. */
  const ended = (id: string) => until(id, (j) => jobEnded(j.status));
  return { app, run, job, until, ended };
}
