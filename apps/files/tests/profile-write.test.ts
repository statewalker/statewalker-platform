// #185: a user-scope (profile) setting is written only under a token of the profile's owner. The
// caller's Biscuit token travels with the call, on the server only: from the runtime's entry (run,
// tool) and from a view connection's actions (the token kept at admission) down to the profile
// write, which authorizes it. No client ever receives a token.

import { type Port, RuntimeViews, USER_MOUNTS } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { Vault } from "@statewalker/core.sdk";
import { attenuate } from "@statewalker/core.sdk/access/tokens";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { EditMount, Mount, Unmount } from "@statewalker/system.files/api";
import { AddConnection, RemoveConnection } from "@statewalker/system.s3/api";
import {
  dialogsView,
  SetSetting,
  ShowSettings,
  ToggleTheme,
} from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { describe, expect, test } from "vitest";
import { catalog } from "../catalog.ts";
import "../src/hosts/backends.ts"; // S3, as the application's own hosts have it

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const APP = "org.statewalker.app.files";
const RT = "alice/files";
const KEY = "system.files/confirm-delete";

const setup = async () => {
  const h = localHost(catalog, { debug: true });
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  expect((await call(alice, "create", { id: RT, owner: "alice", application: APP })).status).toBe(
    200,
  );
  expect((await call(alice, "share", "bob", "write")).status).toBe(200);
  const profile = async () => (await h.api("profile", "alice", "settings")) as Json;
  /** A connection whose every frame the test sees, as the client receives it. */
  const connect = async (token: string) => {
    const port = await h.connectWith(token, RT);
    const frames: string[] = [];
    port.addEventListener("message", (e: { data: unknown }) =>
      frames.push(typeof e.data === "string" ? e.data : JSON.stringify(e.data)),
    );
    return { tab: new Subscriber("tab", port as Port), frames };
  };
  return { h, call, alice, bob, profile, connect };
};

test("an editor cannot write the owner's profile through the API; the owner can", async () => {
  const { call, alice, bob, profile } = await setup();
  const bobs = await call(bob, "run", SetSetting.id, { key: KEY, value: false, scope: "user" });
  expect(bobs.status).toBe(403);
  expect((await profile())[KEY]).toBeUndefined();
  // how the page looks to them is their own, kept in the workspace
  expect((await call(bob, "run", ToggleTheme.id, {})).status).toBe(200);
  expect((await profile())["system.workbench/theme"]).toBeUndefined();

  // the editor still writes the runtime's own (workspace) settings
  const ws = await call(bob, "run", SetSetting.id, { key: KEY, value: false });
  expect(ws.status).toBe(200);

  const own = await call(alice, "run", SetSetting.id, { key: KEY, value: false, scope: "user" });
  expect(own.status).toBe(200);
  expect((await profile())[KEY]).toBe(false);
  expect((await call(alice, "run", ToggleTheme.id, {})).status).toBe(200);
  expect((await profile())["system.workbench/theme"]).toBe("dark");
});

test("an editor's view action cannot write the owner's profile; no token reaches a client", async () => {
  const { call, alice, bob, profile, connect } = await setup();
  expect((await call(alice, "run", ShowSettings.id, {})).status).toBe(200);

  const b = await connect(bob);
  await b.tab.until(() => b.tab.model("settings"));
  const refused = await b.tab.act("settings", "set", { key: KEY, value: false, scope: "user" });
  expect(refused.ok).toBe(false);
  expect((await profile())[KEY]).toBeUndefined();

  const a = await connect(alice);
  await a.tab.until(() => a.tab.model("settings"));
  expect(await a.tab.act("settings", "set", { key: KEY, value: false, scope: "user" })).toEqual({
    ok: true,
  });
  expect((await profile())[KEY]).toBe(false);

  const seen = [...a.frames, ...b.frames].join("\n");
  expect(a.frames.length).toBeGreaterThan(0);
  expect(seen).not.toContain(alice);
  expect(seen).not.toContain(bob);
});

test("a narrowed agent token writes the profile only if its own checks allow it", async () => {
  const { call, alice, profile } = await setup();
  const runOnly = attenuate(alice, 'check if operation("run");');
  const refused = await call(runOnly, "run", SetSetting.id, { key: KEY, value: 1, scope: "user" });
  expect(refused.status).toBe(403);
  expect((await profile())[KEY]).toBeUndefined();

  const allowed = attenuate(
    alice,
    'check if operation($o), {"run", "profile-write"}.contains($o);',
  );
  const ok = await call(allowed, "run", SetSetting.id, { key: KEY, value: 2, scope: "user" });
  expect(ok.status).toBe(200);
  expect((await profile())[KEY]).toBe(2);
});

test("a user-scope write with no caller (the runtime's own code) is refused", async () => {
  const { h, profile } = await setup();
  await expect(
    h.api("runtime", RT, "run", SetSetting.id, { key: KEY, value: 3, scope: "user" }),
  ).rejects.toThrow(/profile/);
  expect((await profile())[KEY]).toBeUndefined();
});

// The hub keeps each connection's token by its client id, on the server. A reconnect (same id,
// same token) whose old connection closes late keeps the token; two live connections of one id
// with different tokens refuse its actions rather than run them with no caller or lend one's token
// to the other (#325).
describe("the hub's tokens, per connection", () => {
  const actionType = (seen: (string | undefined)[]) =>
    ({
      type: "t",
      data: [],
      fields: [],
      load: async () => {},
      components: () => [{ id: "root", component: "Text" }],
      actions: {
        go: async ({ scope }: { scope: { caller?: string } }) => void seen.push(scope.caller),
      },
    }) as never;
  const hub = async () => {
    const seen: (string | undefined)[] = [];
    const type = actionType(seen);
    const views = new RuntimeViews((n) => (n === "t" ? type : undefined), {
      workspace: {} as never,
      runtime: {} as never,
    });
    await views.open({ type: "t", params: {} } as never);
    const connect = async (claimed: string, token: string) => {
      const c = new MessageChannel();
      const stop = views.serve(c.port1 as never, { user: "alice", readOnly: false, token });
      const tab = new Subscriber(claimed, c.port2 as never);
      await tab.until(() => tab.surfaces().length);
      return { tab, stop, go: () => tab.act(tab.surfaces()[0] as string, "go", {}) };
    };
    return { seen, connect };
  };

  test("a reconnect whose old connection closes late keeps its token", async () => {
    const { seen, connect } = await hub();
    const old = await connect("page-x", "TOK");
    const now = await connect("page-x", "TOK");
    old.stop();
    await now.go();
    expect(seen).toEqual(["TOK"]);
  });

  test("two live connections of one id with different tokens are refused, never run", async () => {
    const { seen, connect } = await hub();
    const full = await connect("page-x", "FULL");
    const narrow = await connect("page-x", "NARROW");
    expect(await narrow.go()).toMatchObject({
      ok: false,
      error: expect.stringContaining("ambiguous"),
    });
    expect(seen).toEqual([]);
    narrow.stop(); // back to one connection: its own token again
    await full.go();
    expect(seen).toEqual(["FULL"]);
  });
});

// #187: user mounts and the vault are the owner's profile too. Mounting, moving or unmounting a
// storage outside the runtime, and putting or removing a vault entry, need the owner's token; a
// mount on the runtime's own database (sqlite) stays an editor's.
describe("user mounts and the vault: the owner's profile", () => {
  const USER = "page-opfs"; // a storage outside the runtime: a user mount
  const run = async (
    s: Awaited<ReturnType<typeof setup>>,
    token: string,
    id: string,
    args: object,
  ) => s.call(token, "run", id, args);
  const mounts = async (s: Awaited<ReturnType<typeof setup>>) =>
    ((await s.h.api("profile", "alice", "getSetting", USER_MOUNTS)) ?? []) as Json[];

  test("an editor cannot mount, move or unmount the owner's storages; the owner can", async () => {
    const s = await setup();
    const { alice, bob } = s;
    const refused = await run(s, bob, Mount.id, { name: "bobs", backend: USER, root: "x" });
    expect(refused.status).toBe(403);
    expect(await mounts(s)).toEqual([]);

    expect(
      (await run(s, alice, Mount.id, { name: "shared", backend: USER, root: "s" })).status,
    ).toBe(200);
    expect((await mounts(s)).map((m) => m.name)).toEqual(["shared"]);
    const moved = await run(s, bob, EditMount.id, { name: "shared", mountPoint: "elsewhere" });
    expect(moved.status).toBe(403);
    expect((await mounts(s))[0].mountPoint).toBeUndefined();
    const gone = await run(s, bob, Unmount.id, { name: "shared", confirm: false });
    expect(gone.status).toBe(403);
    expect((await mounts(s)).map((m) => m.name)).toEqual(["shared"]);

    // the runtime's own database storage is not the profile: an editor mounts it
    expect((await run(s, bob, Mount.id, { name: "scratch", backend: "sqlite" })).status).toBe(200);

    expect((await run(s, alice, Unmount.id, { name: "shared", confirm: false })).status).toBe(200);
    expect(await mounts(s)).toEqual([]);
  });

  test("an editor's view actions (the mounts table) cannot change the owner's mounts", async () => {
    const s = await setup();
    const { alice, bob, connect } = s;
    expect((await s.call(alice, "run", ShowSettings.id, {})).status).toBe(200);
    const b = await connect(bob);
    const a = await connect(alice);
    await b.tab.until(() => b.tab.model("mounts"));
    await a.tab.until(() => a.tab.model("mounts"));
    const until = async (check: () => Promise<boolean>) => {
      for (let i = 0; i < 100 && !(await check()); i++) await new Promise((r) => setTimeout(r, 20));
    };

    // Alice's button shows her a form; she fills it, and the mount is in her profile
    const answer = async (who: typeof a, user: string, values: object) => {
      const dialog = () => who.tab.model(dialogsView(user))?.dialog;
      await who.tab.until(() => dialog());
      await who.tab.act(dialogsView(user), "answer", { id: dialog().id, choice: "ok", values });
    };
    const form = { "parameter.root": "s" };
    expect(await a.tab.act("mounts", "mount", { type: "browser" })).toEqual({ ok: true });
    await answer(a, "alice", { title: "Shared", folder: "/", ...form });
    await until(async () => (await mounts(s)).length === 1);
    const [{ name }] = await mounts(s);
    expect(name).toBe("browser-shared");

    // Bob's: the action is accepted, its command refused (an error notification)
    expect(await b.tab.act("mounts", "mount", { type: "browser" })).toEqual({ ok: true });
    await answer(b, "bob", { title: "Bobs", folder: "/", ...form });
    await new Promise((r) => setTimeout(r, 200)); // the command runs detached
    expect((await mounts(s)).map((m) => m.name)).toEqual([name]);

    // Bob's Configure (move it): refused, the mount unchanged
    expect(await b.tab.act("mounts", "configure", { name })).toEqual({ ok: true });
    await answer(b, "bob", { title: "Moved by Bob", mountPoint: "/elsewhere", ...form });
    await new Promise((r) => setTimeout(r, 200));
    expect((await mounts(s))[0]).toMatchObject({ title: "Shared", mountPoint: "shared" });
  });

  test("an editor cannot remove the owner's S3 storage or its vault key", async () => {
    const s = await setup();
    const { h, alice, bob } = s;
    const page = h.connect(RT, "storage");
    servePageFiles(
      page as never,
      async () => new MemFilesApi(),
      vaultAgent(async () => "pw"),
    );
    const added = await run(s, alice, AddConnection.id, {
      title: "Team",
      endpoint: "http://127.0.0.1:1",
      bucket: "team",
      accessKeyId: "AK",
      secretAccessKey: "s3cr3t",
    });
    expect(added.status).toBe(200);
    const KEY = "system.s3/s3-team.secret-access-key";
    expect(await h.api("profile", "alice", "vaultKeys")).toEqual([KEY]);

    const removed = await run(s, bob, RemoveConnection.id, { id: "team", confirm: false });
    expect(removed.status).toBe(403);
    expect(await h.api("profile", "alice", "vaultKeys")).toEqual([KEY]);
    // a vault write with no caller (the runtime's own code) is refused too
    await expect(
      h.api("runtime", RT, "call", `workspace://${RT}`, Vault.id, "remove", [KEY]),
    ).rejects.toThrow(/profile/);
    expect(await h.api("profile", "alice", "vaultKeys")).toEqual([KEY]);

    expect(
      (await run(s, alice, RemoveConnection.id, { id: "team", confirm: false })).value,
    ).toEqual({ removed: true });
    expect(await h.api("profile", "alice", "vaultKeys")).toEqual([]);
    (page as MessagePort).close();
  }, 30_000);
});
