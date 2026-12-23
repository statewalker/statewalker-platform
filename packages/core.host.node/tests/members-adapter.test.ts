// The runtime's access list for fragments (`Members`): read by any member, changed only by an
// admin's own token (never an agent's, a member's or nobody's), heard however it changes; and what
// changing or taking back access does to a page already open: its view connection ends, and one
// opened again has the new level.

import { Subscriber } from "@statewalker/core.host/testing";
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  type MemberGrant,
  Members,
  newCatalog,
  Views,
} from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test, vi } from "vitest";
import "../src/backends.js";
import { localHost } from "../src/index.js";

const any = s.json<Record<string, string>>({ type: "object" });
const List = commandToken("org.example.grants/list", {
  title: "List",
  access: "read",
  input: any,
  output: s.json<{ grants: MemberGrant[]; here: string[]; heard: number }>({ type: "object" }),
});
// open to every member and agent, so that what refuses them is the adapter, not the command
const Change = commandToken("org.example.grants/change", {
  title: "Change",
  access: "read",
  expose: ["agent"],
  input: any,
  output: any,
});
let heard = 0;
const grants = defineFragment({
  id: "org.example.grants",
  start: (scope) => scope.workspace.require(Members).onChange(() => void heard++),
  contributes: [
    command(List, async (ctx) => ({
      grants: ctx.get(Members).list({ caller: ctx.caller }),
      here: (ctx.get(Views).members?.() ?? []).map((m) => m.user),
      heard,
    })),
    command(Change, async (ctx, { name = "", level, as }) => {
      const options = as === "nobody" ? {} : { caller: ctx.caller };
      if (level) await ctx.get(Members).set(name, level as "read", options);
      else await ctx.get(Members).remove(name, options);
      return {};
    }),
  ],
});
const app: Application = {
  id: "org.example.app.grants",
  version: "1.0.0",
  fragments: [grants.id],
};
const RT = "alice/grants";

async function setUp() {
  heard = 0;
  const h = localHost(newCatalog([app], [grants]));
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const run = async (token: string, cmd: { id: string }, args: object = {}) => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args: [cmd.id, args] }),
      }),
    );
    // biome-ignore lint/suspicious/noExplicitAny: a reply's value is any JSON
    return { status: res.status, value: ((await res.json()) as any).value };
  };
  return { h, alice, bob, run };
}

test("the owner first, then the access list; an admin changes it, and it is heard", async () => {
  const { alice, bob, run } = await setUp();
  expect((await run(alice, Change, { name: "zoe", level: "read" })).status).toBe(200);
  expect((await run(alice, Change, { name: "bob", level: "write" })).status).toBe(200);
  const { value } = await run(bob, List);
  expect(value.grants).toEqual([
    { name: "alice", level: "admin", owner: true },
    { name: "bob", level: "write" },
    { name: "zoe", level: "read" },
  ]);
  expect(value.heard).toBe(2);
  await run(alice, Change, { name: "bob" });
  expect((await run(bob, List)).status).toBe(403);
});

test("not an editor, not an agent, not the runtime's own work", async () => {
  const { h, alice, bob, run } = await setUp();
  await h.api("runtime", RT, "share", "bob", "editor");
  const grant = { name: "mallory", level: "admin" };
  expect((await run(bob, Change, grant)).status).toBe(403);
  expect((await run(asAgent(alice, "assistant"), Change, grant)).status).toBe(403);
  expect((await run(alice, Change, { ...grant, as: "nobody" })).status).toBe(401);
  expect((await run(alice, List)).value.grants).toHaveLength(2);
});

test("access taken back ends the member's open page, and nobody else's", async () => {
  const { h, alice, bob, run } = await setUp();
  await h.api("runtime", RT, "share", "bob", "viewer");
  const a = new Subscriber("alice", await h.connectWith(alice, RT));
  const port = await h.connectWith(bob, RT);
  let closed = false;
  (port as unknown as EventTarget).addEventListener("close", () => {
    closed = true;
  });
  const b = new Subscriber("bob", port);
  const here = async () => (await run(alice, List)).value.here as string[];
  await a.until(() => true);
  await b.until(() => true);
  await expect.poll(here).toEqual(["alice", "bob"]);
  await h.api("runtime", RT, "share", "bob", null);
  await expect.poll(here).toEqual(["alice"]);
  await expect.poll(() => closed).toBe(true);
});

test("a new level reaches a page already open: its connection ends, unless the level is the same", async () => {
  const { h, bob } = await setUp();
  await h.api("runtime", RT, "share", "bob", "viewer");
  const open = async () => {
    const port = await h.connectWith(bob, RT);
    const state = { closed: false };
    (port as unknown as EventTarget).addEventListener("close", () => {
      state.closed = true;
    });
    const tab = new Subscriber("bob", port);
    await tab.until(() => true);
    return state;
  };
  const reading = await open();
  await h.api("runtime", RT, "share", "bob", "viewer");
  await h.api("runtime", RT, "share", "carol", "editor"); // another's: not theirs
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(reading.closed).toBe(false);
  await h.api("runtime", RT, "share", "bob", "editor");
  await expect.poll(() => reading.closed).toBe(true);
  // an editor made a viewer keeps no connection that may write
  const writing = await open();
  await h.api("runtime", RT, "share", "bob", "viewer");
  await expect.poll(() => writing.closed).toBe(true);
});

test("someone else's removal ends no page whose token has expired; the member's own still does", async () => {
  const { h, bob } = await setUp();
  await h.api("runtime", RT, "share", "bob", "viewer");
  await h.api("runtime", RT, "share", "carol", "viewer");
  const port = await h.connectWith(bob, RT);
  let closed = false;
  (port as unknown as EventTarget).addEventListener("close", () => {
    closed = true;
  });
  const tab = new Subscriber("bob", port);
  await tab.until(() => true);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 3_600_000 });
  try {
    await h.api("runtime", RT, "share", "carol", null);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(closed).toBe(false);
    await h.api("runtime", RT, "share", "bob", null);
    await expect.poll(() => closed).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test("a page lends its storages only while its person is an owner here", async () => {
  const { h, alice, bob } = await setUp();
  const lend = async (token: string) => {
    const port = await h.connectWith(token, RT, "storage");
    const state = { closed: false };
    (port as unknown as EventTarget).addEventListener("close", () => {
      state.closed = true;
    });
    return state;
  };
  await h.api("runtime", RT, "share", "bob", "owner");
  const [hers, first] = [await lend(alice), await lend(bob)];
  await h.api("runtime", RT, "share", "carol", "editor");
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(first.closed).toBe(false);
  await h.api("runtime", RT, "share", "bob", "editor");
  await expect.poll(() => first.closed).toBe(true);
  await h.api("runtime", RT, "share", "bob", "owner");
  const second = await lend(bob);
  await h.api("runtime", RT, "share", "bob", null);
  await expect.poll(() => second.closed).toBe(true);
  expect(hers.closed).toBe(false);
});
