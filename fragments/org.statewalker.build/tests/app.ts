// The build fragment's test application (statewalker/statewalker-root#859): this fragment, a
// stand-in builder (`tests/stand-in.ts`) and what they require (system.files for the projects,
// system.l10n, system.workbench for the notifications), run in the Node host in one process and
// driven through the runtime's command API at the edge, as a page or an agent calls it. It
// declares the hosting need the builders bring: a cross-origin isolated page.

import { asAgent } from "@statewalker/core.app-runtime/access";
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import { type AnyFragment, type MountDeclaration, newCatalog } from "@statewalker/core.kernel";
import { WriteFile } from "@statewalker/system.files/api";
import { buildTestApp, FRAGMENTS } from "./app-catalog.js";

export { buildTestApp, FRAGMENTS };
export const RT = "alice/build";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
}

/** A runtime of the test application, owned by alice, with `mounts`; `bob` an editor. `extra`:
 * fragments a test adds (a builder of its own). `data`: the host keeps its objects there, so
 * `restart` stops it and starts another over the same disk, as a host restarts (its jobs go on).
 * `offered`: fragments the catalog has beside the application's, to install while it runs. */
export async function start(
  mounts: (string | MountDeclaration)[] = ["w"],
  extra: AnyFragment[] = [],
  { data, offered = [] }: { data?: string; offered?: AnyFragment[] } = {},
) {
  const app = {
    ...buildTestApp,
    fragments: [...buildTestApp.fragments, ...extra.map((f) => f.id)],
  };
  // `offered`: in the catalog, not in the application (installed while the runtime runs)
  const catalog = newCatalog([app], [...FRAGMENTS, ...extra, ...offered]);
  let h = localHost(catalog, data ? { data } : {});
  let alice = await h.login("alice");
  let bob = await h.login("bob");
  let carol = await h.login("carol");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id, mounts });
  await h.api("runtime", RT, "share", "bob", "editor");
  await h.api("runtime", RT, "share", "carol", "viewer");
  /** Stops the host and starts another over its disk (with `data`). */
  const restart = async () => {
    if (!data) throw new Error("A restart needs the host's data on disk");
    await h.close();
    h = localHost(catalog, { data });
    // a new host signs with new keys: everyone signs in again
    alice = await h.login("alice");
    bob = await h.login("bob");
    carol = await h.login("carol");
  };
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
    return { status: res.status, value: body.value, error: body.error?.message };
  };
  const run = <T>(token: string, command: { id: string }, args: object) =>
    call<T>(token, "run", [command.id, args]);
  const ok = async <T>(token: string, command: { id: string }, args: object): Promise<T> => {
    const r = await run<T>(token, command, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  /** Writes a file as `token`'s holder (the files fragment's command: the change stream hears). */
  const write = (token: string, uri: string, text: string) => ok(token, WriteFile, { uri, text });
  return {
    get h() {
      return h;
    },
    restart,
    get alice() {
      return alice;
    },
    get bob() {
      return bob;
    },
    get carol() {
      return carol;
    },
    get agent() {
      return asAgent(alice, "assistant");
    },
    call,
    run,
    ok,
    write,
  };
}

/** Waits until `check` holds (polling), or fails after `ms`. */
export async function until<T>(check: () => Promise<T | undefined | false>, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
}
