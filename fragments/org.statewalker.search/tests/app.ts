// The search fragment's test application (statewalker/statewalker-root#862; tests/app-catalog.ts)
// run in the Node host in one process and driven through the runtime's command API at the edge, as a page or an agent calls
// it. `alice` owns the runtime (mount `notes`), `bob` is a viewer, `agent` is alice's token
// narrowed for an agent.

import { localHost } from "@statewalker/core.host.node";
import { type MountDeclaration, newCatalog } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { fragments, searchTestApp } from "./app-catalog.js";

export { fragments, searchTestApp };
export const catalog = newCatalog([searchTestApp], fragments);

export const RT = "alice/search";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
  /** The failure's code and data (a declared error's, `invalid-input`, `internal`). */
  code?: string;
  data?: unknown;
}

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
export type Json = any;

/** A runtime of the test application, owned by alice, with `mounts`; `bob` a viewer. */
export async function start(
  mounts: (string | MountDeclaration)[] = ["notes"],
  {
    again = false,
    projects,
    ...options
  }: {
    /** The folder of the application's shipped files (the model). */
    shipped?: string;
    /** Where the host keeps its objects; in memory by default. */
    data?: string;
    /** The runtime is in `data` already. */
    again?: boolean;
    /** The projects that the runtime's configuration declares. */
    projects?: { path: string; settings?: Record<string, unknown> }[];
  } = {},
) {
  const h = localHost(catalog, options);
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  if (!again) {
    await h.api("runtime", RT, "create", {
      id: RT,
      owner: "alice",
      application: searchTestApp.id,
      mounts,
      ...(projects ? { projects } : {}),
    });
    await h.api("runtime", RT, "share", "bob", "viewer");
  }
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
