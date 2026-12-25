// The wiki's test application (tests/app-catalog.ts) on the Node host in one process, driven
// through the runtime's command API at the edge, as a page or an agent calls it. `alice` owns the
// runtime (mount `notes`), `bob` is a viewer, `agent` is alice's token narrowed for an agent.

import { localHost } from "@statewalker/core.host.node";
import { newCatalog } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { fragments, wikiTestApp } from "./app-catalog.js";

export { fragments, wikiTestApp };
export const catalog = newCatalog([wikiTestApp], fragments);

export const RT = "alice/wiki";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
export type Json = any;
/** Runs a command as one caller: its value, or throws with the error. */
export type Ok = (command: { id: string }, args?: object) => Promise<Json>;

/** A runtime of the test application, owned by alice, with mount `notes`; `bob` a viewer.
 * `shipped`: the folder of the files the application ships (the model of search by meaning). */
export async function start(shipped?: string) {
  const h = localHost(catalog, shipped ? { shipped } : {});
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: wikiTestApp.id,
    mounts: ["notes"],
  });
  await h.api("runtime", RT, "share", "bob", "viewer");
  const call = async (token: string, method: string, args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as {
      value?: Json;
      error?: { code: string; message: string; data?: unknown };
    };
    // the envelope's message (statewalker/statewalker-root#1006)
    return { status: res.status, value: body.value, error: body.error?.message };
  };
  /** Runs a command as `token`'s holder: its reply (status, value or error). */
  const run = (token: string, command: { id: string }, args: object = {}) =>
    call(token, "run", [command.id, args]);
  /** The commands as `token`'s holder. */
  const as =
    (token: string): Ok =>
    async (command, args = {}) => {
      const r = await run(token, command, args);
      if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
      return r.value;
    };
  /** A runtime method as alice (`setRules`, `tools`, …). */
  const owner = async (method: string, ...args: unknown[]) => {
    const r = await call(alice, method, args);
    if (r.status !== 200) throw new Error(`${method}: ${r.status} ${r.error}`);
    return r.value;
  };
  return { h, alice, bob, agent: asAgent(alice, "assistant"), run, as, owner };
}
