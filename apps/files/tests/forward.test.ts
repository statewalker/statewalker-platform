// The forwarded fetch (statewalker/statewalker-root#834, step 3; #813): <prefix>/fragments/<id>/
// <path> reaches fragment <id>'s server half, its `fetch`, as data, in its own instance, with
// the envelope of the caller the runtime verified. Reading needs read on the runtime, anything
// else write; the token never reaches the server half.

import { attenuate } from "@statewalker/core.app-runtime/access";
import { localHost } from "@statewalker/core.host.node";
import {
  command,
  commandToken,
  defineFragment,
  defineServer,
  type ForwardedRequest,
  type ForwardedResponse,
  newCatalog,
  type ServerContext,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { datalog } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { catalog as base } from "../catalog.ts";

const RT = "alice/files";
const SITE = "org.statewalker.site";
const PLAIN = "org.statewalker.plain";

const state = { count: s.integer({ default: 0 }) };
type Ctx = ServerContext<typeof state>;
const server = defineServer(
  {
    fetch: async (
      { state, envelope }: Ctx,
      request: ForwardedRequest,
    ): Promise<ForwardedResponse> => {
      if (request.path === "count" && request.method === "POST") {
        const n = state.get("count") + 1;
        state.put("count", n);
        return { status: 201, body: String(n) };
      }
      if (request.path === "missing") return { status: 404, body: "no such page" };
      return {
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          principal: envelope.principal ?? null,
          role: envelope.role ?? null,
          path: request.path,
          query: request.query,
          authorization: request.headers.authorization ?? null,
          body: request.body ? new TextDecoder().decode(request.body) : null,
        }),
      };
    },
  },
  { state },
);
const site = defineFragment({ id: SITE, version: "1.0.0", server });
const plain = defineFragment({
  id: PLAIN,
  version: "1.0.0",
  contributes: () => [command(commandToken(`${PLAIN}/x`), async () => 1)],
});
const catalog = newCatalog(
  [...base.applications.values()],
  [...base.fragments.values(), site as never, plain as never],
);

async function setup() {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.files",
  });
  await h.api("runtime", RT, "install", SITE);
  await h.api("runtime", RT, "install", PLAIN);
  await h.api("runtime", RT, "share", "bob", "viewer");
  const at = (token: string, path: string, init: RequestInit = {}) =>
    h.fetch(
      new Request(`http://local/runtimes/alice/files/fragments/${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}` },
      }),
    );
  return { h, alice, bob, at };
}

test("a GET reaches the server half with the caller's envelope, the path and the query; never the token", async () => {
  const { alice, bob, at } = await setup();
  const res = await at(alice, `${SITE}/pages/a%20b?x=1`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/json");
  expect(await res.json()).toEqual({
    principal: "alice",
    role: "owner",
    path: "pages/a%20b",
    query: { x: "1" },
    authorization: null,
    body: null,
  });
  expect(((await (await at(bob, SITE)).json()) as { role: string }).role).toBe("viewer");
  const missing = await at(alice, `${SITE}/missing`);
  expect([missing.status, await missing.text()]).toEqual([404, "no such page"]);
});

test("anything but a read needs write: the owner counts, a viewer is refused before the server half", async () => {
  const { alice, bob, at } = await setup();
  const count = (token: string) => at(token, `${SITE}/count`, { method: "POST", body: "x" });
  const first = await count(alice);
  expect([first.status, await first.text()]).toEqual([201, "1"]);
  expect((await count(bob)).status).toBe(403);
  expect(await (await count(alice)).text()).toBe("2");
});

test("a fragment the runtime does not have, or one without a fetch, is a 404", async () => {
  const { alice, at } = await setup();
  expect((await at(alice, `${PLAIN}/x`)).status).toBe(404);
  expect((await at(alice, "org.statewalker.none/x")).status).toBe(404);
  expect((await at(alice, "system.files/x")).status).toBe(404);
});

test("a token narrowed to running commands does not fetch", async () => {
  const { alice, at } = await setup();
  const runOnly = attenuate(alice, datalog`check if operation("run");`.source);
  expect((await at(runOnly, SITE)).status).toBe(403);
});

test("the caller's path rules apply to the URIs a forwarded request names", async () => {
  const { h, alice, bob, at } = await setup();
  await h.api("runtime", RT, "setRules", [
    { path: "resource://notes/private", mode: "hidden", role: "viewer" },
  ]);
  const ask = (token: string, uri: string) =>
    at(token, `${SITE}/page?uri=${encodeURIComponent(uri)}`);
  expect((await ask(alice, "resource://notes/private/p.md")).status).toBe(200);
  expect((await ask(bob, "resource://notes/a.md")).status).toBe(200);
  expect((await ask(bob, "resource://notes/private/p.md")).status).toBe(404);
});
