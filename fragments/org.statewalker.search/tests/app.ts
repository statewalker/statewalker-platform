// The search fragment's test application (statewalker/statewalker-root#862): a minimal application
// of this fragment and what it requires (system.files for the projects' storages and the change
// stream, system.l10n, system.workbench which system.files requires), run in the Node host in one
// process and driven through the runtime's command API at the edge, as a page or an agent calls
// it. `alice` owns the runtime (mount `notes`), `bob` is a viewer, `agent` is alice's token
// narrowed for an agent.

import { asAgent } from "@statewalker/core.access";
import { localHost } from "@statewalker/core.host.node";
import {
  type AnyFragment,
  type Application,
  type MountDeclaration,
  newCatalog,
} from "@statewalker/core.kernel";
import files from "@statewalker/system.files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import search from "../src/index.js";

export const searchTestApp: Application = {
  id: "org.statewalker.search.tests",
  version: "1.0.0",
  title: "Search (tests)",
  fragments: [l10n.id, workbench.id, files.id, search.id],
};

export const fragments: AnyFragment[] = [l10n, workbench, files, search];
export const catalog = newCatalog([searchTestApp], fragments);

export const RT = "alice/search";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
}

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
export type Json = any;

/** A runtime of the test application, owned by alice, with `mounts`; `bob` a viewer. */
export async function start(mounts: (string | MountDeclaration)[] = ["notes"]) {
  const h = localHost(catalog);
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: searchTestApp.id,
    mounts,
  });
  await h.api("runtime", RT, "share", "bob", "viewer");
  const call = async <T = Json>(
    token: string,
    method: string,
    args: unknown[],
  ): Promise<Reply<T>> => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as { value?: T; error?: string };
    return { status: res.status, ...body };
  };
  /** Runs a command as `token`'s holder: its reply (status, value or error). */
  const run = <T = Json>(token: string, command: { id: string }, args: object = {}) =>
    call<T>(token, "run", [command.id, args]);
  /** Runs a command as `token`'s holder; its value, or throws with the error. */
  const ok = async <T = Json>(
    token: string,
    command: { id: string },
    args: object = {},
  ): Promise<T> => {
    const r = await run<T>(token, command, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  /** A runtime method as alice (`setRules`, `tools`, …). */
  const owner = async (method: string, ...args: unknown[]) => {
    const r = await call(alice, method, args);
    if (r.status !== 200) throw new Error(`${method}: ${r.status} ${r.error}`);
    return r.value;
  };
  return { h, alice, bob, agent: asAgent(alice, "assistant"), call, run, ok, owner };
}
