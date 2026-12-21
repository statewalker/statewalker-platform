// The FSM process fragment's runs in the Jobs views (statewalker/statewalker-root#885): a test
// application of this fragment, the jobs fragment (system.jobs: the Jobs commands and views, the
// starter told when a job ends) and what they require (system.l10n, system.workbench), in the
// Node host, driven through the runtime's command API at the edge, as a page or an agent calls it.
// alice owns the runtime (an admin); bob and carol write.

import { asAgent } from "@statewalker/core.app-runtime/access";
import { localHost } from "@statewalker/core.host.node";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { type Application, newCatalog } from "@statewalker/core.kernel";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const fsmProcess = await fragmentPackage(new URL("../..", import.meta.url));

export const fsmJobsApp: Application = {
  id: "org.statewalker.fsm-process.jobs-tests",
  version: "1.0.0",
  title: "Processes as jobs (tests)",
  fragments: [l10n.id, workbench.id, jobs.id, fsmProcess.id],
};

export const RT = "alice/fsm-jobs";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
}

export async function start() {
  const h = localHost(newCatalog([fsmJobsApp], [l10n, workbench, jobs, fsmProcess]), {
    debug: true,
  });
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const carol = await h.login("carol");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: fsmJobsApp.id });
  await h.api("runtime", RT, "share", "bob", "write");
  await h.api("runtime", RT, "share", "carol", "write");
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
    /** A subscriber connection to the runtime's view hub, as `token`'s holder. */
    connect: (token: string) => h.connectWith(token, RT),
  };
}
