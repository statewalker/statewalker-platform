// The system.peers fragment (statewalker/statewalker-root#834, step 5): which peers of an HTTPeers
// mesh may reach this runtime (the runtime's `Peers` adapter, from the list its own instance
// keeps), the admin commands that change it, and the host's transport (`./host`, its library
// @statewalker/core.edge-peers).
import { checkKeys, contribute, Peers, Registry, Workspace } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { ANY_PEER, Expose, ID, ListPeers, Unexpose } from "../src/api.js";
import * as host from "../src/host.js";
import peers from "../src/index.js";

/** The fragment in a registry, its server half on an in-memory kv (its instance's storage). */
function assemble() {
  const store = new Map<string, unknown>();
  const kv = {
    get: (key: string) => store.get(key),
    put: (key: string, value: unknown) => void store.set(key, value),
    delete: (key: string) => void store.delete(key),
    list: () => [...store.entries()],
  };
  const registry = new Registry();
  const workspace = new Workspace({ id: "w", registry, projects: [] });
  checkKeys(peers, peers.contributes?.({} as never) ?? []);
  const server = peers.server as Record<string, (ctx: unknown, ...a: unknown[]) => unknown>;
  contribute(registry, peers, async (method, args) => server[method]?.({ kv }, ...args), {
    workspace,
  } as never);
  const run = <A, R>(token: { id: string }, args: A) =>
    registry.command(token.id)?.run(args) as Promise<R>;
  return { workspace, store, run };
}

test("the fragment is system.peers; its commands are under its id", () => {
  expect(peers.id).toBe(ID);
  expect(ID).toBe("system.peers");
  expect(Expose.access).toBe("admin");
  expect(Unexpose.access).toBe("admin");
  expect(ListPeers.access).toBe("read");
});

test("a runtime admits no peer until one is exposed to; then that one, or any with *", async () => {
  const { workspace, store, run } = assemble();
  const admits = (peer: string) => workspace.require(Peers).admits(peer);
  expect(await admits("bob-laptop")).toBe(false);
  expect(await run(Expose, { peer: "bob-laptop" })).toEqual(["bob-laptop"]);
  expect(await admits("bob-laptop")).toBe(true);
  expect(await admits("eve")).toBe(false);
  expect(await run(Expose, { peer: "bob-laptop" })).toEqual(["bob-laptop"]); // once
  expect(await run(Expose, { peer: ANY_PEER })).toEqual(["bob-laptop", "*"]);
  expect(await admits("eve")).toBe(true);
  expect(await run(ListPeers, {})).toEqual(["bob-laptop", "*"]);
  expect(await run(Unexpose, { peer: ANY_PEER })).toEqual(["bob-laptop"]);
  expect(await admits("eve")).toBe(false);
  // kept in the fragment's own instance, never a setting anyone with write could change
  expect(store.get("peers")).toEqual(["bob-laptop"]);
  expect(peers.settings).toBeUndefined();
  await expect(run(Expose, { peer: " " })).rejects.toThrow(/peer id/);
});

test("./host is the transport: core.edge-peers' and the Worker hosts' attested edge", () => {
  expect(Object.keys(host).sort()).toEqual([
    "peerCallFetch",
    "peersFetch",
    "platformDispatch",
    "servePlatform",
    "workerEdge",
  ]);
});
