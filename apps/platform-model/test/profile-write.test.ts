// #185: a user-scope (profile) setting is written only under a token of the profile's owner. The
// caller's Biscuit token travels with the call, on the server only: from the runtime's entry (run,
// tool) and from a view connection's actions (the token kept at admission) down to the profile
// write, which authorizes it. No client ever receives a token.

import { describe, expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { SetSetting, ShowSettings, ToggleTheme } from "../fragments/workbench/api.ts";
import { attenuate } from "../src/auth/auth.ts";
import { localHost } from "../src/hosts/local-host.ts";
import { type Port, RuntimeViews } from "../src/views/runtime-views.ts";
import { Subscriber } from "../src/views/subscriber.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const APP = "org.example.files-app";
const RT = "alice/files";
const KEY = "org.example.files/confirmDelete";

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
  expect((await call(bob, "run", ToggleTheme.id, {})).status).toBe(403); // nested run, same caller
  expect((await profile())["org.example.workbench/theme"]).toBeUndefined();

  // the editor still writes the runtime's own (workspace) settings
  const ws = await call(bob, "run", SetSetting.id, { key: KEY, value: false });
  expect(ws.status).toBe(200);

  const own = await call(alice, "run", SetSetting.id, { key: KEY, value: false, scope: "user" });
  expect(own.status).toBe(200);
  expect((await profile())[KEY]).toBe(false);
  expect((await call(alice, "run", ToggleTheme.id, {})).status).toBe(200);
  expect((await profile())["org.example.workbench/theme"]).toBe("dark");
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
// with different tokens leave the id with no caller rather than lend one's token to the other.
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

  test("two live connections of one id with different tokens act with no caller", async () => {
    const { seen, connect } = await hub();
    const full = await connect("page-x", "FULL");
    const narrow = await connect("page-x", "NARROW");
    await narrow.go();
    expect(seen).toEqual([undefined]);
    narrow.stop(); // back to one connection: its own token again
    await full.go();
    expect(seen).toEqual([undefined, "FULL"]);
  });
});
