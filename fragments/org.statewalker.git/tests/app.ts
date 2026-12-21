// The git fragment's test application (statewalker/statewalker-root#858): a minimal application
// of this fragment and what it requires (system.files for the projects' storages, system.l10n,
// system.workbench which system.files requires), run in the Node host in one process and driven
// through the runtime's command API at the edge, as a page or an agent calls it.

import { asAgent } from "@statewalker/core.app-runtime/access";
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import {
  type AnyFragment,
  type Application,
  type MountDeclaration,
  newCatalog,
  withServer,
} from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import gitRuntime from "../src/index.js";
import { server as gitServer } from "../src/server.js";

// each fragment's halves, built apart, paired as a catalog pairs them
const files = withServer(filesRuntime, filesServer);
const git = withServer(gitRuntime, gitServer);

export const gitTestApp: Application = {
  id: "org.statewalker.git.tests",
  version: "1.0.0",
  title: "Git (tests)",
  fragments: [l10n.id, workbench.id, files.id, git.id],
};

export const catalog = newCatalog([gitTestApp], [l10n, workbench, files, git]);

export const RT = "alice/git";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
  /** The failure's code (a declared one, `invalid-input`, `internal`). */
  code?: string;
  data?: unknown;
}

/** A runtime of the test application, owned by alice, with `mounts`; `bob` an editor. `extra`:
 * fragments a test adds to the application (a stand-in for another part of the platform). */
export async function start(
  mounts: (string | MountDeclaration)[] = ["p"],
  extra: AnyFragment[] = [],
) {
  const app = { ...gitTestApp, fragments: [...gitTestApp.fragments, ...extra.map((f) => f.id)] };
  const h = localHost(
    extra.length ? newCatalog([app], [l10n, workbench, files, git, ...extra]) : catalog,
  );
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: app.id,
    mounts,
  });
  await h.api("runtime", RT, "share", "bob", "editor");
  const call = async <T>(token: string, method: string, args: unknown[]): Promise<Reply<T>> => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as {
      value?: T;
      error?: { code: string; message: string; data?: unknown };
    };
    // the envelope's message (statewalker/statewalker-root#1006)
    return {
      status: res.status,
      value: body.value,
      error: body.error?.message,
      code: body.error?.code,
      data: body.error?.data,
    };
  };
  /** Runs a command as `token`'s holder: its reply (status, value or error). */
  const run = <T>(token: string, command: { id: string }, args: object) =>
    call<T>(token, "run", [command.id, args]);
  /** Runs a command as `token`'s holder; its value, or throws with the error. */
  const ok = async <T>(token: string, command: { id: string }, args: object): Promise<T> => {
    const r = await run<T>(token, command, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  return { h, alice, bob, agent: asAgent(alice, "assistant"), call, run, ok };
}
