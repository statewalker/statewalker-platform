// The sites' test application: this fragment, the chain that reads its files, the jobs, and the
// model of model.ts, in the Node host. alice owns it, bob edits, carol reads.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import filesRuntime from "@statewalker/system.files";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import { GetJob, type JobInfo, ListJobs } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SiteStatus, WriteSite } from "../src/api.js";
import modelFragment from "./model.js";

export const sites = await fragmentPackage(new URL("..", import.meta.url));
const files = withServer(filesRuntime, filesServer);
const build = withServer(buildRuntime, buildServer);
export const fragments = () => [l10n, workbench, files, jobs, build, modelFragment, sites];

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
export type Json = any;
export const ROOT = "resource://notes";
export const SITE = `${ROOT}/about`;

export const CONTENTS = `---
sources:
  - src/**
  - "!**/drafts/**"
---
# About the works

- [Budget](budget.md): what was agreed
  - Payments
- [Planning](planning.md)
`;
export const SOURCES = {
  "src/contract.md": "# Contract\n\nThe budget agreed is 1200 euros.\nThe roof is red.\n",
  "src/notes/bank.txt": "Payments of 300 euros in May.\nPayments of 500 euros in June.\n",
  "src/plan.md": "# Plan\n\nPlanning starts in March.\n",
  "src/drafts/old.md": "The budget was 9999 euros.\n",
};

export async function setup(
  contents = CONTENTS,
  sources: Record<string, string> = SOURCES,
  more: Parameters<typeof testApplication>[0] = [],
) {
  const app = await testApplication([...fragments(), ...more], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const write = (path: string, text: string) => run(WriteFile, { uri: `${ROOT}/${path}`, text });
  const read = (path: string): Promise<string | undefined> =>
    run(ReadFile, { uri: `${ROOT}/${path}` }).then(
      (r) => r.text,
      () => undefined,
    );
  for (const [path, text] of Object.entries(sources)) await write(path, text);
  if (contents) await write("about/contents.md", contents);
  const ended = (job: string) =>
    until(async () => {
      const j = (await run(GetJob, { job })) as JobInfo & { log: { text: string }[] };
      return j.ended !== undefined && j;
    });
  return {
    app,
    run,
    write,
    read,
    ended,
    /** Waits until no job runs. */
    rest: () =>
      until(async () => (await run(ListJobs)).jobs.every((j: JobInfo) => j.ended !== undefined)),
    /** Writes the site, and waits for its end. */
    async site(input: object = {}) {
      const { job } = await run(WriteSite, { uri: SITE, ...input });
      return ended(job);
    },
    states: async () =>
      Object.fromEntries(
        (await run(SiteStatus, { uri: SITE })).pages.map((p: Json) => [
          p.uri.slice(SITE.length + 1),
          p.state,
        ]),
      ),
  };
}

export async function until<T>(
  check: () => Promise<T | undefined | false>,
  ms = 20_000,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
}
