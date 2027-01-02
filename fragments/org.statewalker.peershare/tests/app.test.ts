// PeerShare on its own test application (statewalker-platform#338): the fragment and what it
// requires (system.l10n's L10n; the runtime's Views), with system.workbench for settings. Tested
// through its commands, signed in through the edge: each member's Sharer (its name and Services),
// kept across a sleep; refusals; no agent tool; the Sharer and Guest views the page draws from. The
// mesh itself runs in the page (its client half's tests); its language, with its sidecar, runs in
// apps/peershare's tests.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AddService,
  EditService,
  GetSharer,
  guestView,
  RemoveService,
  SetDefault,
  SetName,
  ShowGuest,
  ShowSharer,
  sharerView,
  ToggleService,
} from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const peershare = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
async function peershareRuntime() {
  const app = await testApplication([l10n, workbench, peershare]);
  return { app, run: app.run as (command: { id: string }, args?: object) => Promise<Json> };
}

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("a Sharer's name and Services are kept, and survive a sleep", async () => {
  const { app, run } = await peershareRuntime();
  expect(await run(GetSharer)).toEqual({ name: "", services: [] });
  await run(SetName, { name: "  Dirk " });
  const dev = await run(AddService, {
    name: "Dev server",
    kind: "bridged",
    target: "http://localhost:5173",
  });
  expect(dev).toEqual({ id: "dev-server" });
  await run(AddService, { name: "Docs", kind: "direct", target: "https://docs.example.org" });
  app.sleep();
  const sharer = await run(GetSharer);
  expect(sharer.name).toBe("Dirk");
  expect(sharer.services.map((s: Json) => [s.id, s.isDefault, s.enabled])).toEqual([
    ["dev-server", true, true],
    ["docs", false, true],
  ]);
  await run(SetDefault, { id: "docs" });
  await run(ToggleService, { id: "dev-server", enabled: false });
  const edited = await run(EditService, {
    id: "docs",
    name: "Handbook",
    kind: "direct",
    target: "https://handbook.example.org",
  });
  expect(edited).toMatchObject({ id: "docs", name: "Handbook", isDefault: true });
  const after = await run(RemoveService, { id: "docs", confirm: false });
  expect(after.services).toEqual([
    expect.objectContaining({ id: "dev-server", isDefault: true, enabled: false }),
  ]);
});

test("a target a kind cannot share is refused, and says why", async () => {
  const { run } = await peershareRuntime();
  await expect(
    run(AddService, { name: "Site", kind: "direct", target: "http://example.org" }),
  ).rejects.toThrow("A website must use https://");
  await expect(
    run(AddService, { name: "Local", kind: "direct", target: "http://localhost:3000" }),
  ).rejects.toThrow(/local proxy/);
  await expect(
    run(AddService, { name: " ", kind: "bridged", target: "http://localhost:3000" }),
  ).rejects.toThrow("A Service needs a name");
  await expect(run(RemoveService, { id: "nope", confirm: false })).rejects.toMatchObject({
    code: "refused",
    message: "No such Service",
    data: { reason: "unknown-service", message: "No such Service" },
  });
});

test("no command is an agent's tool", async () => {
  const { app } = await peershareRuntime();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.includes("peershare"))).toEqual([]);
});

test("the Sharer view gives the page the Services, the relay and the Invite page; its actions change them", async () => {
  const { app, run } = await peershareRuntime();
  await run(SetSetting, {
    key: "org.statewalker.peershare/relay",
    value: "/dns4/relay.example/tcp/443/wss/p2p/12D3KooA, /ip4/127.0.0.1/tcp/9/ws/p2p/12D3KooB",
  });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowSharer);
  expect(surfaceId).toBe(sharerView("test")); // the member's own
  await tab.until(() => tab.model(surfaceId)?.labels);
  const model = tab.model(surfaceId);
  expect(model.title).toBe("PeerShare");
  expect(model.services).toEqual([]);
  expect(model.mesh).toEqual({
    relayAddrs: [
      "/dns4/relay.example/tcp/443/wss/p2p/12D3KooA",
      "/ip4/127.0.0.1/tcp/9/ws/p2p/12D3KooB",
    ],
    invitePage: "",
  });
  await tab.act(surfaceId, "add", {
    name: "App",
    kind: "bridged",
    target: "http://localhost:3999",
  });
  await tab.until(() => tab.model(surfaceId).services.length === 1);
  await tab.act(surfaceId, "add", { name: "Bad", kind: "direct", target: "http://x.org" });
  await tab.until(() => tab.model(surfaceId).status === "A website must use https://");
  await tab.act(surfaceId, "set-name", { name: "Dirk" });
  await tab.until(() => tab.model(surfaceId).name === "Dirk");
  expect(tab.model(surfaceId).status).toBe("");
  await tab.act(surfaceId, "toggle", { id: "app", enabled: false });
  await tab.until(() => tab.model(surfaceId).services[0].enabled === false);
  await run(ShowWorkbench);
  const kept = tab.act(surfaceId, "remove", { id: "app" });
  await answer(tab, "test", "Remove the service App?", "cancel");
  await kept;
  expect((await run(GetSharer)).services).toHaveLength(1);
  const gone = tab.act(surfaceId, "remove", { id: "app" });
  await answer(tab, "test", "Remove the service App?");
  await gone;
  await tab.until(() => tab.model(surfaceId).services.length === 0);
  app.sleep();
});

test("the Guest view is the member's own, and gives the page the relay", async () => {
  const { app, run } = await peershareRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowGuest);
  expect(surfaceId).toBe(guestView("test")); // the member's own
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).title).toBe("PeerShare Invite");
  expect(tab.model(surfaceId).mesh.relayAddrs).toEqual([]);
});

test("each member has their own Sharer", async () => {
  const app = await testApplication([l10n, workbench, peershare], { owner: "alice" });
  const [alice, bob] = ["alice", "bob"];
  const call = (user: string, method: string, ...args: unknown[]) =>
    app.callAs(user, method, ...args);
  const run = (user: string, command: { id: string }, args: object = {}) =>
    app.runAs(user, command, args);
  await call(alice, "share", "bob", "editor");
  await run(alice, AddService, { name: "Mine", kind: "bridged", target: "http://localhost:1" });
  expect((await run(bob, GetSharer)).services).toEqual([]);
  await expect(run(bob, RemoveService, { id: "mine", confirm: false })).rejects.toThrow(
    "No such Service",
  );
  expect((await run(alice, GetSharer)).services).toHaveLength(1);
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

test("a Service removed comes back by Undo as it was: paused, and the Default", async () => {
  const { app, run } = await peershareRuntime();
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowWorkbench);
  const add = (name: string) =>
    run(AddService, { name, kind: "direct", target: `https://${name}.example.org` });
  await add("one");
  await add("two");
  await run(ToggleService, { id: "one", enabled: false });
  await run(RemoveService, { id: "one", confirm: false });
  await undo(tab, "test", "Service removed: one");
  await expect
    .poll(async () =>
      (await run(GetSharer)).services.map((s: Json) => [s.id, s.isDefault, s.enabled]),
    )
    .toEqual([
      ["two", false, true],
      ["one", true, false],
    ]);
});
