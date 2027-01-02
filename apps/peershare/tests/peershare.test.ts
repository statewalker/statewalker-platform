// The PeerShare application (statewalker/statewalker-platform#326): sandclaw's PeerShare on the
// platform. The runtime keeps each member's Sharer (its name and Services); the Sharer view gives
// the page that draws it the Services, the relay and the Invite page, and the Guest view the relay.
// The mesh itself runs in that page (the fragment's client half).

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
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
} from "@statewalker/fragment.peershare/api";
import { SetSetting, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/peershare";

async function peershareRuntime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.peershare",
  });
  return { h, run };
}

test("a Sharer's name and Services are kept, and survive a sleep", async () => {
  const { h, run } = await peershareRuntime();
  expect(await run(GetSharer)).toEqual({ name: "", services: [] });
  await run(SetName, { name: "  Dirk " });
  const dev = await run(AddService, {
    name: "Dev server",
    kind: "bridged",
    target: "http://localhost:5173",
  });
  expect(dev).toEqual({ id: "dev-server" });
  await run(AddService, { name: "Docs", kind: "direct", target: "https://docs.example.org" });
  h.sleep();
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
  await expect(run(RemoveService, { id: "nope", confirm: false })).rejects.toThrow(
    "No such Service",
  );
});

test("no command is an agent's tool", async () => {
  const { h } = await peershareRuntime();
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.includes("peershare"))).toEqual([]);
});

/** Answers the question on the page once it is there. */
async function yes(tab: Subscriber, title: string) {
  const dialog = () => tab.model(WORKBENCH_VIEW)?.dialog as Json;
  await tab.until(() => dialog()?.title === title);
  await tab.act(WORKBENCH_VIEW, "answer", { id: dialog().id, choice: "yes", values: {} });
}

test("the Sharer view gives the page the Services, the relay and the Invite page; its actions change them", async () => {
  const { h, run } = await peershareRuntime();
  await run(SetSetting, {
    key: "org.statewalker.peershare/relay",
    value: "/dns4/relay.example/tcp/443/wss/p2p/12D3KooA, /ip4/127.0.0.1/tcp/9/ws/p2p/12D3KooB",
  });
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowSharer);
  expect([sharerView("test"), sharerView("")]).toContain(surfaceId);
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
  const removed = tab.act(surfaceId, "remove", { id: "app" });
  await yes(tab, "Remove the service App?");
  await removed;
  await tab.until(() => tab.model(surfaceId).services.length === 0);
  h.sleep();
});

test("the Guest view is the member's own, and gives the page the relay", async () => {
  const { h, run } = await peershareRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowGuest);
  expect([guestView("test"), guestView("")]).toContain(surfaceId);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).title).toBe("PeerShare Invite");
  expect(tab.model(surfaceId).mesh.relayAddrs).toEqual([]);
});

test("each member has their own Sharer", async () => {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: "alice/peershare", args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json.value ?? json;
  };
  const run = (token: string, command: { id: string }, args: object = {}) =>
    call(token, "run", command.id, args);
  await call(alice, "create", {
    id: "alice/peershare",
    owner: "alice",
    application: "org.statewalker.app.peershare",
  });
  await call(alice, "share", "bob", "editor");
  await run(alice, AddService, { name: "Mine", kind: "bridged", target: "http://localhost:1" });
  expect((await run(bob, GetSharer)).services).toEqual([]);
  await expect(run(bob, RemoveService, { id: "mine", confirm: false })).rejects.toThrow(
    "No such Service",
  );
  expect((await run(alice, GetSharer)).services).toHaveLength(1);
});

test("PeerShare speaks the interface language: its one multi-locale sidecar (org.statewalker.peershare.l10n)", async () => {
  const { h, run } = await peershareRuntime();
  await run(SetSetting, { key: "system.l10n/locale", value: "fr" });
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowSharer);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).labels["services.add"]).toBe("Partager un service");
  await run(SetSetting, { key: "system.l10n/locale", value: "de" });
  await tab.until(() => tab.model(surfaceId).labels["services.add"] === "Dienst teilen");
  await run(SetSetting, { key: "system.l10n/locale", value: "ru" });
  await expect(
    run(AddService, { name: "Сайт", kind: "direct", target: "http://example.org" }),
  ).rejects.toThrow("Сайт должен использовать https://");
  h.sleep();
});

test("every text PeerShare shows is in each of its languages", async () => {
  const { TEXTS } = await import("../../../fragments/org.statewalker.peershare/src/texts.ts");
  const { REFUSALS } = await import("../../../fragments/org.statewalker.peershare/src/commands.ts");
  const keys = [
    ...Object.keys(TEXTS),
    ...Object.keys(REFUSALS).map((r) => `refusal.${r}`),
    "views.sharer",
    "views.guest",
    "error.refused",
    "menus.view.org.statewalker.peershare/show",
    "menus.view.org.statewalker.peershare/guest",
    "settingsGroups.peershare.title",
    "settings.relay.title",
    "settings.relay.description",
    "settings.invite-page.title",
    "settings.invite-page.description",
  ].sort();
  for (const locale of ["de", "fr", "ru"]) {
    const { default: texts } = await import(
      `../../../fragments/org.statewalker.peershare/src/l10n/${locale}.json`
    );
    // its help page's are checked with every fragment's (tests/help.test.ts)
    const own = Object.keys(texts).filter((k) => !k.startsWith("help."));
    expect(own.sort(), locale).toEqual(keys);
  }
});
