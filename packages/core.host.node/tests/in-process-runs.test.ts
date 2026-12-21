// A command run in process for a caller (`withCaller`: a command running another, a view's
// action, an agent's tool call) passes the runtime entry's checks as a call through the edge does
// (statewalker/statewalker-platform#345): the caller's token authorized for that command (its
// level, a narrowed token's own checks), every URI its arguments name readable, and its reply
// without what the caller may not read.

import { attenuate } from "@statewalker/core.app-runtime/access";
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  Peers,
  provide,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import "../src/backends.js";

import { s } from "@statewalker/core.kernel/schema";
import { localHost } from "../src/index.js";

const Via = commandToken("org.example.inner/via", {
  title: "Via",
  access: "read",
  input: s.json<{ id: string; args: object; count?: boolean }>({ type: "object" }),
});
const Write = commandToken("org.example.inner/write", {
  title: "Write",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<string>({}),
});
const Echo = commandToken("org.example.inner/echo", {
  title: "Echo",
  access: "read",
  input: s.json<{ uri?: string; give?: boolean }>({ type: "object" }),
  output: s.json<{ uri?: string; list: string[] }>({ type: "object" }),
});
const inner = defineFragment({
  id: "org.example.inner",
  contributes: [
    // runs another command for its own caller; `count`: answers only how many entries its reply
    // lists (so the entry's own redaction of this reply cannot hide what the inner one let out)
    command(Via, async (scope, { id, args, count }) => {
      const value = await scope.runtime.run({ id } as never, args as never);
      return count ? { count: (value as { list: string[] }).list.length } : value;
    }),
    command(Write, async () => "written"),
    // every peer of the mesh may reach the runtime (system.peers' `*`)
    provide(Peers, { level: "workspace", create: () => ({ admits: async () => true }) }),
    command(Echo, async (_scope, { uri, give }) => ({
      ...(uri ? { uri } : {}),
      list: give ? ["resource://p/secret/b", "resource://p/open"] : [],
    })),
  ],
});
const app: Application = { id: "org.example.app.inner", version: "1.0.0", fragments: [inner.id] };
const RT = "alice/inner";

async function setUp() {
  const h = localHost(newCatalog([app], [inner]));
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  await h.api("runtime", RT, "share", "bob", "viewer");
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/secret", mode: "hidden", user: "bob" },
  ]);
  const via = async (
    token: string,
    id: string,
    args: object = {},
    count = false,
    peer?: string,
  ) => {
    const res = await h.fetch(
      new Request("http://local/runtimes/alice/inner/api/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args: [Via.id, { id, args, count }] }),
      }),
      peer,
    );
    const body = (await res.json()) as {
      value?: unknown;
      error?: { code: string; message: string; data?: unknown };
    };
    return { status: res.status, value: body.value, error: body.error?.message };
  };
  return { alice, bob, via };
}

test("a viewer's read command runs no write command for them (403)", async () => {
  const { alice, bob, via } = await setUp();
  expect(await via(alice, Write.id)).toMatchObject({ status: 200, value: "written" });
  expect((await via(bob, Write.id)).status).toBe(403);
});

test("a URI the caller may not see, named to an inner command, is missing (404)", async () => {
  const { alice, bob, via } = await setUp();
  // `id`/`args` name it only inside the inner call's arguments: the entry sees `Via`'s
  expect((await via(bob, Echo.id, { uri: "resource://p/secret/a" })).status).toBe(404);
  expect((await via(alice, Echo.id, { uri: "resource://p/secret/a" })).status).toBe(200);
});

test("an inner command's reply holds nothing the caller may not read", async () => {
  const { alice, bob, via } = await setUp();
  expect(await via(alice, Echo.id, { give: true }, true)).toMatchObject({ value: { count: 2 } });
  expect(await via(bob, Echo.id, { give: true }, true)).toMatchObject({ value: { count: 1 } });
});

test("a narrowed token's own checks hold for what it runs in process", async () => {
  const { alice, via } = await setUp();
  // may run Via (a read), and nothing that is not a read
  const reader = attenuate(alice, 'check if operation("run"), command($c), class($c, "read");');
  expect((await via(reader, Echo.id, {})).status).toBe(200);
  expect((await via(reader, Write.id)).status).toBe(403);
});

test("a peer's grant holds one hop in: the peer the entry proved goes with the call (gate)", async () => {
  const { alice, via } = await setUp();
  const grant = attenuate(alice, 'check if peer("bob-machine");');
  expect(await via(grant, Echo.id, {}, false, "bob-machine")).toMatchObject({
    status: 200,
    value: { list: [] },
  });
  // the same grant from any other peer, or from no peer, is refused
  expect((await via(grant, Echo.id, {}, false, "mallory")).status).toBe(403);
  expect((await via(grant, Echo.id, {})).status).toBe(403);
});
