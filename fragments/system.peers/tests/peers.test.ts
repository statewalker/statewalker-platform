// The system.peers fragment (statewalker/statewalker-root#834, step 5): which peers of an HTTPeers
// mesh may reach this runtime (the runtime's `Peers` adapter, from the list its server part
// keeps), the admin commands that change it, and the host's transport (`./host`, its library
// @statewalker/system.peers/mesh).
import { Subscriber, serverInstance } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import {
  checkKeys,
  contractProblems,
  contribute,
  Peers,
  Registry,
  Workspace,
  withServer,
} from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { ANY_PEER, Expose, ID, ListPeers, Unexpose } from "../src/api.js";
import * as host from "../src/host.js";
import runtime from "../src/index.js";
import { server } from "../src/server.js";

// its runtime half and its server part, built apart, paired as a host pairs them
const peers = withServer(runtime, server);

/** The fragment in a registry, its server half on an in-memory store (its instance's storage). */
function assemble() {
  const instance = serverInstance(server);
  const registry = new Registry();
  const workspace = new Workspace({ id: "w", registry, projects: [] });
  checkKeys(peers, peers.contributes ?? []);
  const methods = peers.server as Record<string, (ctx: unknown, ...a: unknown[]) => unknown>;
  contribute(registry, peers, async (method, args) => methods[method]?.(instance.ctx, ...args), {
    workspace,
  } as never);
  const run = <A, R>(token: { id: string }, args: A) =>
    registry.command(token.id)?.run(args) as Promise<R>;
  return { workspace, stored: instance.stored, run };
}

test("the fragment is system.peers; its commands are under its id", () => {
  expect(peers.id).toBe(ID);
  expect(ID).toBe("system.peers");
  expect(Expose.access).toBe("admin");
  expect(Unexpose.access).toBe("admin");
  expect(ListPeers.access).toBe("read");
});

test("a runtime admits no peer until one is exposed to; then that one, or any with *", async () => {
  const { workspace, stored, run } = assemble();
  const admits = (peer: string) => workspace.requireFor(Peers, undefined).admits(peer);
  expect(await admits("bob-laptop")).toBe(false);
  expect(await run(Expose, { peer: "bob-laptop" })).toEqual(["bob-laptop"]);
  expect(await admits("bob-laptop")).toBe(true);
  expect(await admits("eve")).toBe(false);
  expect(await run(Expose, { peer: "bob-laptop" })).toEqual(["bob-laptop"]); // once
  expect(await run(Expose, { peer: ANY_PEER })).toEqual(["bob-laptop", "*"]);
  expect(await admits("eve")).toBe(true);
  expect(await run(ListPeers, {})).toEqual(["bob-laptop", "*"]);
  expect(await run(Unexpose, { peer: ANY_PEER, confirm: false })).toEqual(["bob-laptop"]);
  expect(await admits("eve")).toBe(false);
  // kept in the fragment's own instance, never a setting anyone with write could change
  expect(stored().peers).toEqual(["bob-laptop"]);
  expect(peers.settings).toBeUndefined();
  // spaces around a peer id go
  expect(await run(Expose, { peer: " carol " })).toEqual(["bob-laptop", "carol"]);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("a peer id with whitespace is refused as invalid input; only an admin exposes", async () => {
  const app = await testApplication([peers], { owner: "alice" });
  for (const peer of [" ", "bob laptop", "x".repeat(api.MAX_PEER + 1)])
    await expect(app.run(Expose, { peer }), JSON.stringify(peer)).rejects.toMatchObject({
      code: "invalid-input",
    });
  expect(await app.run(Expose, { peer: "bob-laptop" })).toEqual(["bob-laptop"]);
  await app.call("share", "bob", "editor");
  await expect(app.runAs("bob", Expose, { peer: "*" })).rejects.toThrow();
  expect(await app.runAs("bob", ListPeers, {})).toEqual(["bob-laptop"]);
}, 60_000);

test("./host is the transport: ./mesh's and the Worker hosts' attested edge", () => {
  expect(Object.keys(host).sort()).toEqual([
    "peerCallFetch",
    "peersFetch",
    "platformDispatch",
    "servePlatform",
    "workerEdge",
  ]);
});

/** Presses Undo in the notification that says `said`, on `user`'s page. */
async function undo(tab: Subscriber, user: string, said: string) {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const notice = (): any => tab.model(box)?.notifications?.find((n: any) => n.message === said);
  await tab.until(() => notice());
  const [{ label, command, args }] = notice().actions;
  expect(label).toBe("Undo");
  await tab.act(box, "run", { command, args });
}

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("a peer no longer exposed to is so again by Undo", async () => {
  const app = await testApplication([l10n, workbench, peers], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  await app.run(Expose, { peer: "bob-laptop" });
  const kept = app.run(Unexpose, { peer: "bob-laptop" });
  await answer(tab, "alice", "Close this workspace to bob-laptop?", "cancel");
  expect(await kept).toEqual(["bob-laptop"]);
  const gone = app.run(Unexpose, { peer: "bob-laptop" });
  await answer(tab, "alice", "Close this workspace to bob-laptop?");
  expect(await gone).toEqual([]);
  await undo(tab, "alice", "bob-laptop no longer reaches this workspace");
  await expect.poll(() => app.run(ListPeers)).toEqual(["bob-laptop"]);
});
