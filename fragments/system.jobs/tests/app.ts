// The jobs fragment's test application (statewalker/statewalker-root#880): this fragment, what it
// requires (system.l10n; system.workbench, whose notifications tell a starter their job ended) and
// a stand-in whose long work runs as jobs (stand-in.ts) and one whose own tasks are jobs it provides
// (source-stand-in.ts), in the Node host (CellB in process, its
// Workflows on workerd's engine), driven through the runtime's command API at the edge, as a page
// or an agent calls it. alice owns the runtime (an admin); bob and carol are editors.

import { localHost } from "@statewalker/core.host.node";
import { type Application, newCatalog, withServer } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import jobs from "../src/index.js";
import jobsTexts from "../src/l10n/index.js";
import { sourceStandIn, squatter } from "./source-stand-in.js";
import { standIn } from "./stand-in.js";

export const jobsTestApp: Application = {
  id: "system.jobs.tests",
  version: "1.0.0",
  title: "Jobs (tests)",
  fragments: [l10n.id, workbench.id, jobs.id, standIn.id, sourceStandIn.id],
};

// with its sidecar: the starter's notifications in the interface language
export const FRAGMENTS = [l10n, workbench, jobs, jobsTexts, standIn, sourceStandIn];

/** The same with a fragment that tries to provide another's jobs (source-stand-in.ts). */
export const squatterTestApp: Application = {
  ...jobsTestApp,
  id: "system.jobs.tests-squatter",
  fragments: [...jobsTestApp.fragments, squatter.id],
};

const files = withServer(filesRuntime, filesServer);

/** The same with the files fragment, over a mount "notes": the files a job works on (files.ts). */
export const filesTestApp: Application = {
  ...jobsTestApp,
  id: "system.jobs.tests-files",
  fragments: [...jobsTestApp.fragments, files.id],
};

export const RT = "alice/jobs";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
}

export async function start(application: Application = jobsTestApp) {
  const h = localHost(
    newCatalog([jobsTestApp, squatterTestApp, filesTestApp], [...FRAGMENTS, squatter, files]),
    {
      debug: true,
    },
  );
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const carol = await h.login("carol");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: application.id,
    mounts: ["notes"],
  });
  await h.api("runtime", RT, "share", "bob", "editor");
  await h.api("runtime", RT, "share", "carol", "editor");
  /** Runs a command as `token`'s holder: its reply (status, value or error). */
  const run = async <T>(token: string, cmd: { id: string }, args: object = {}) => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args: [cmd.id, args] }),
      }),
    );
    const body = (await res.json()) as {
      value?: T;
      error?: { code: string; message: string; data?: unknown };
    };
    // the envelope's message (statewalker/statewalker-root#1006)
    return {
      status: res.status,
      ...body,
      ...(body.error ? { error: body.error.message } : {}),
    } as Reply<T>;
  };
  /** Runs a command as `token`'s holder; its value, or throws with the error. */
  const ok = async <T>(token: string, cmd: { id: string }, args: object = {}): Promise<T> => {
    const r = await run<T>(token, cmd, args);
    if (r.status !== 200) throw new Error(`${cmd.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  /** A subscriber connection to the runtime's view hub, as `token`'s holder. */
  const connect = (token: string) => h.connectWith(token, RT);
  return {
    h,
    alice,
    bob,
    carol,
    /** alice's assistant, and another agent of hers. */
    agent: asAgent(alice, "assistant"),
    other: asAgent(alice, "planner"),
    run,
    ok,
    connect,
  };
}

/** Waits until `check` holds (every 50 ms, 20 s at most). */
export async function until(check: () => Promise<boolean> | boolean, ms = 20_000): Promise<void> {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  if (!(await check())) throw new Error(`timed out waiting for ${check}`);
}
