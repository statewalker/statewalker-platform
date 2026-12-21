// Discovery (statewalker/statewalker-root#834, step 4): <prefix>/.well-known/openapi.json per
// runtime and /.well-known/host.json per host, both filtered to what the caller may see: the
// runtime lists only what the caller's token and role let them call there.

import { attenuate } from "@statewalker/core.app-runtime/access";
import { localHost } from "@statewalker/core.host.node";
import {
  command,
  commandToken,
  defineFragment,
  defineServer,
  type JsonSchema,
  newCatalog,
  withServer,
} from "@statewalker/core.kernel";
import { datalog } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { catalog as base } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: an OpenAPI document is JSON
type Json = any;
const RT = "alice/files";
const WEB = "org.statewalker.web";
const INPUT: JsonSchema = { type: "object", properties: { q: { type: "string" } } };

// its version, as a host pairs a package's halves (`withServer`): the package's
const web = withServer(
  defineFragment({
    id: WEB,
    server: defineServer({ fetch: async () => ({ body: "ok" }) }),
    contributes: [
      command(
        commandToken(`${WEB}/search`, {
          title: "Search",
          access: "read",
          expose: ["http"],
          input: INPUT,
        }),
        async () => [],
        { title: "Search" },
      ),
      command(
        commandToken(`${WEB}/clear`, { title: "Clear", access: "write", expose: ["http"] }),
        async () => 0,
      ),
      command(
        commandToken(`${WEB}/get-note`, {
          title: "Get note",
          access: "read",
          http: { method: "GET", path: "notes/:name" },
        }),
        async () => "",
      ),
      command(
        commandToken(`${WEB}/put-note`, {
          title: "Put note",
          access: "write",
          http: { method: "PUT", path: "notes/:name" },
        }),
        async () => "",
      ),
      command(commandToken(`${WEB}/inside`, { title: "Inside", access: "read" }), async () => 0),
    ],
  }),
  undefined,
  { version: "1.0.0" },
);
const catalog = newCatalog(
  [...base.applications.values()],
  [...base.fragments.values(), web as never],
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
  await h.api("runtime", RT, "install", WEB);
  await h.api("runtime", RT, "share", "bob", "viewer");
  const openapi = async (token: string): Promise<Json> => {
    const res = await h.fetch(
      new Request("http://local/runtimes/alice/files/.well-known/openapi.json", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  return { h, alice, bob, openapi };
}

const methodsOf = (doc: Json, path: string) => Object.keys(doc.paths[path] ?? {}).sort();

test("the owner's openapi: the runtime's routes, its http commands with their schemas, its routes and server halves", async () => {
  const { alice, openapi } = await setup();
  const doc = await openapi(alice);
  expect(doc.status).toBe(200);
  expect(doc.openapi).toBe("3.1.0");
  expect(doc.servers).toEqual([{ url: "/runtimes/alice/files" }]);
  expect(doc.components.securitySchemes.bearer).toEqual({ type: "http", scheme: "bearer" });

  const search = doc.paths[`/commands/${WEB}/search`].post;
  expect(search.operationId).toBe(`${WEB}/search`);
  expect(search.summary).toBe("Search");
  expect(search.requestBody.content["application/json"].schema).toEqual(INPUT);
  expect(methodsOf(doc, `/commands/${WEB}/clear`)).toEqual(["post"]);
  // a declared route is exposed to http: under commands/ too
  expect(methodsOf(doc, `/commands/${WEB}/get-note`)).toEqual(["post"]);
  expect(doc.paths[`/commands/${WEB}/inside`]).toBeUndefined();

  const notes = doc.paths[`/http/${WEB}/notes/{name}`];
  expect(Object.keys(notes).sort()).toEqual(["get", "put"]);
  expect(notes.get.parameters).toEqual([
    { name: "name", in: "path", required: true, schema: { type: "string" } },
  ]);
  expect(methodsOf(doc, `/fragments/${WEB}/{path}`)).toEqual([
    "delete",
    "get",
    "patch",
    "post",
    "put",
  ]);
  expect(methodsOf(doc, "/content")).toEqual(["get", "put"]);
  expect(methodsOf(doc, "/api/share")).toEqual(["post"]);
  expect(methodsOf(doc, "/api/removeRuntime")).toEqual(["post"]);
  expect(methodsOf(doc, "/mcp")).toEqual(["post"]);
  // only the fragments with a fetch have a server half to reach
  expect(doc.paths["/fragments/system.files/{path}"]).toBeUndefined();
});

test("a viewer's openapi lists only what a viewer may call", async () => {
  const { bob, openapi } = await setup();
  const doc = await openapi(bob);
  expect(doc.status).toBe(200);
  expect(doc.paths[`/commands/${WEB}/search`]).toBeDefined();
  expect(doc.paths[`/commands/${WEB}/clear`]).toBeUndefined();
  expect(methodsOf(doc, `/http/${WEB}/notes/{name}`)).toEqual(["get"]);
  expect(methodsOf(doc, `/fragments/${WEB}/{path}`)).toEqual(["get"]);
  expect(methodsOf(doc, "/content")).toEqual(["get"]);
  expect(doc.paths["/api/share"]).toBeUndefined();
  expect(doc.paths["/api/removeRuntime"]).toBeUndefined();
  expect(doc.paths["/api/describe"]).toBeDefined();
});

test("a narrowed token sees what it narrows to; a stranger none of it", async () => {
  const { h, alice, openapi } = await setup();
  const reads = attenuate(alice, datalog`check if needs("read");`.source);
  const doc = await openapi(reads);
  expect(doc.paths[`/commands/${WEB}/search`]).toBeDefined();
  expect(doc.paths[`/commands/${WEB}/clear`]).toBeUndefined();
  expect(methodsOf(doc, "/content")).toEqual(["get"]);
  expect(doc.paths["/api/share"]).toBeUndefined();
  expect((await openapi(await h.login("carol"))).status).toBe(403);
});

test("/.well-known/host.json names the caller and the runtimes' routes", async () => {
  const { h, alice } = await setup();
  const res = await h.fetch(
    new Request("http://local/.well-known/host.json", {
      headers: { authorization: `Bearer ${alice}` },
    }),
  );
  const host = (await res.json()) as Json;
  expect(host.caller).toEqual({ user: "alice", teams: [] });
  expect(host.runtimes.openapi).toBe("/runtimes/{user}/{name}/.well-known/openapi.json");
});

test("openapi carries the fragment index and the MCP tools the caller may run", async () => {
  const { alice, bob, openapi } = await setup();
  const doc = await openapi(alice);
  const fragments = doc["x-statewalker"].fragments as { id: string; version: string }[];
  expect(fragments.find((f) => f.id === WEB)).toEqual({ id: WEB, version: "1.0.0" });
  expect(fragments.map((f) => f.id)).toContain("system.files");
  const tools = (doc["x-statewalker"].tools as { name: string }[]).map((t) => t.name);
  expect(tools).toContain("system_files__write");
  const viewer = (await openapi(bob))["x-statewalker"].tools.map((t: { name: string }) => t.name);
  expect(viewer).toContain("system_files__read");
  expect(viewer).not.toContain("system_files__write");
});

test("host.json lists the runtimes the caller's token may reach, each with its links", async () => {
  const { h, alice, bob } = await setup();
  const carol = await h.login("carol");
  await h.api("runtime", "carol/notes", "create", {
    id: "carol/notes",
    owner: "carol",
    application: "org.statewalker.app.files",
  });
  const runtimesOf = async (token: string) => {
    const res = await h.fetch(
      new Request("http://local/.well-known/host.json", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    return ((await res.json()) as Json).runtimes.reachable as Json[];
  };
  const mine = await runtimesOf(alice);
  expect(mine).toEqual([
    {
      id: RT,
      title: expect.any(String),
      app: { id: "org.statewalker.app.files", version: expect.any(String) },
      links: {
        self: "/runtimes/alice/files",
        openapi: "/runtimes/alice/files/.well-known/openapi.json",
        mcp: "/runtimes/alice/files/mcp",
      },
    },
  ]);
  // shared with bob as a viewer: he reaches it; carol reaches only her own
  expect((await runtimesOf(bob)).map((r) => r.id)).toEqual([RT]);
  expect((await runtimesOf(carol)).map((r) => r.id)).toEqual(["carol/notes"]);
  // taken back, or removed: gone
  await h.api("runtime", RT, "share", "bob", null);
  expect(await runtimesOf(bob)).toEqual([]);
  await h.api("runtime", "carol/notes", "removeRuntime");
  expect(await runtimesOf(carol)).toEqual([]);
});

test("host.json describes the host: its bindings and limits", async () => {
  const { h } = await setup();
  const host = (await (
    await h.fetch(new Request("http://local/.well-known/host.json"))
  ).json()) as Json;
  expect(host.host.bindings).toEqual(["RUNTIME", "FRAGMENT", "PROFILE"]);
  expect(host.host.limits.runtimeRemovalDays).toBe(30);
  expect(host.runtimes.reachable).toBeUndefined();
});
