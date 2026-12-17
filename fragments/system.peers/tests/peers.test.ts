// The system.peers fragment (statewalker/statewalker-root#834, step 5): which peers of an HTTPeers
// mesh may reach this runtime (the runtime's `Peers` adapter, from the setting
// `system.peers/peers`), the commands that change it, and the host's transport (`./host`, its
// library @statewalker/core.edge-peers).
import { checkKeys, contribute, Peers, Registry, Workspace } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { ANY_PEER, Expose, ID, ListPeers, PEERS_SETTING, Unexpose } from "../src/api.js";
import * as host from "../src/host.js";
import peers from "../src/index.js";

/** The fragment in a registry whose workspace keeps its settings in memory. */
function assemble() {
  const settings = new Map<string, unknown>([[PEERS_SETTING, []]]);
  const registry = new Registry();
  const workspace = new Workspace({ id: "w", registry, projects: [] });
  registry.add({
    id: "runtime/settings",
    source: "test",
    level: "workspace",
    create: () => ({
      get: async (key: string) => settings.get(key),
      set: async (key: string, value: unknown) => void settings.set(key, value),
    }),
  } as never);
  checkKeys(peers, peers.contributes?.({} as never) ?? []);
  contribute(registry, peers, async () => undefined, { workspace } as never);
  const run = <A, R>(token: { id: string }, args: A) =>
    registry.command(token.id)?.run(args) as Promise<R>;
  return { workspace, settings, run };
}

test("the fragment is system.peers; its commands are under its id", () => {
  expect(peers.id).toBe(ID);
  expect(ID).toBe("system.peers");
  expect(Expose.access).toBe("admin");
  expect(Unexpose.access).toBe("admin");
  expect(ListPeers.access).toBe("read");
});

test("a runtime admits no peer until one is exposed to; then that one, or any with *", async () => {
  const { workspace, settings, run } = assemble();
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
  expect(settings.get(PEERS_SETTING)).toEqual(["bob-laptop"]);
  await expect(run(Expose, { peer: " " })).rejects.toThrow(/peer id/);
});

test("./host is the transport: core.edge-peers' servePlatform and peersFetch", () => {
  expect(Object.keys(host).sort()).toEqual(["peersFetch", "servePlatform"]);
});
