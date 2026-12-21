// HTTP-exposed commands (statewalker/statewalker-root#834, step 2): a command exposed to "http" is
// served at POST <prefix>/commands/<id>; one that declares `http: { method, path }` at
// <prefix>/http/<fragment id>/<path>. Either way it runs through the JSON API's path: the token,
// the runtime's authorizer (the command's access and its exposure), the caller's path rules, the
// reply redacted.

import { attenuate } from "@statewalker/core.app-runtime/access";
import { localHost } from "@statewalker/core.host.node";
import { command, commandToken, defineFragment, newCatalog } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { WriteFile } from "@statewalker/system.files/api";
import { datalog } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { catalog as base } from "../catalog.ts";

const RT = "alice/files";
const WEB = "org.statewalker.web";

const Echo = commandToken(`${WEB}/echo`, {
  title: "Echo",
  access: "read",
  expose: ["http"],
  input: s.json<{ x?: number }>({ type: "object", properties: { x: { type: "number" } } }),
});
const Inside = commandToken(`${WEB}/inside`, {
  title: "Inside",
  access: "read",
  input: s.json<object>({ type: "object" }),
});
const GetNote = commandToken(`${WEB}/get-note`, {
  title: "Get note",
  access: "read",
  http: { method: "GET", path: "notes/:name" },
  input: s.json<{ name: string }>({ type: "object" }),
});
const PutNote = commandToken(`${WEB}/put-note`, {
  title: "Put note",
  access: "write",
  http: { method: "PUT", path: "notes/:name" },
  input: s.json<{ name: string; text: string }>({ type: "object" }),
});
const Peek = commandToken(`${WEB}/peek`, {
  title: "Peek",
  access: "read",
  expose: ["http"],
  input: s.json<{ uri: string }>({ type: "object" }),
});

const web = defineFragment({
  id: WEB,
  contributes: [
    command(Echo, async (scope, args) => ({ args, caller: !!scope.caller })),
    command(Inside, async () => "inside"),
    command(GetNote, async (_, args) => ({ got: args })),
    command(PutNote, async ({ runtime }, { name, text }) => {
      await runtime.run(WriteFile, { uri: `resource://notes/${name}`, text });
      return { saved: name };
    }),
    command(Peek, async (_, { uri }) => ({ uri })),
  ],
});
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
  await h.api("runtime", RT, "setRules", [
    { path: "resource://notes/private", mode: "hidden", role: "viewer" },
  ]);
  const at = async (token: string | undefined, path: string, init: RequestInit = {}) => {
    const res = await h.fetch(
      new Request(`http://local/runtimes/alice/files/${path}`, {
        ...init,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }),
    );
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };
  const post = (token: string | undefined, path: string, body: unknown) =>
    at(token, path, { method: "POST", body: JSON.stringify(body) });
  return { h, alice, bob, at, post };
}

test("commands/<id>: an http-exposed command runs with its JSON body as its arguments", async () => {
  const { alice, bob, post } = await setup();
  expect(await post(alice, `commands/${Echo.id}`, { x: 1 })).toEqual({
    status: 200,
    body: { value: { args: { x: 1 }, caller: true } },
  });
  // a read command: a viewer runs it too
  expect((await post(bob, `commands/${Echo.id}`, {})).status).toBe(200);
  // no token, no call
  expect((await post(undefined, `commands/${Echo.id}`, {})).status).toBe(401);
  // its arguments are checked against its schema
  const bad = await post(alice, `commands/${Echo.id}`, { x: "one" });
  expect(bad.status).toBe(400);
  expect(bad.body.error).toMatchObject({
    code: "invalid-input",
    message: expect.stringMatching(/Invalid arguments/),
    data: { problems: [expect.any(Object)] },
  });
});

test("commands/<id>: a command not exposed to http is not there", async () => {
  const { alice, post } = await setup();
  expect((await post(alice, `commands/${Inside.id}`, {})).status).toBe(404);
  expect((await post(alice, "commands/org.statewalker.web/none", {})).status).toBe(404);
  // it still runs from a page, through the JSON API
  expect((await post(alice, "api/run", { args: [Inside.id, {}] })).body).toEqual({
    value: "inside",
  });
});

test("http/<fragment>/<path>: a declared route, its arguments from the path, the query and the body", async () => {
  const { alice, bob, at } = await setup();
  expect(await at(alice, `http/${WEB}/notes/a.md?x=1`)).toEqual({
    status: 200,
    body: { got: { name: "a.md", x: "1" } },
  });
  // a write route: the owner writes, a viewer is refused by the authorizer
  const put = (token: string, name: string) =>
    at(token, `http/${WEB}/notes/${name}`, {
      method: "PUT",
      body: JSON.stringify({ text: "# Hi" }),
    });
  expect(await put(alice, "hi.md")).toEqual({ status: 200, body: { saved: "hi.md" } });
  expect((await put(bob, "bob.md")).status).toBe(403);
  // a declared route is exposed to http: commands/<id> serves it too
  expect(
    (await at(alice, `commands/${GetNote.id}`, { method: "POST", body: '{"name":"b"}' })).body,
  ).toEqual({
    value: { got: { name: "b" } },
  });
  // no route: another method, another path, another fragment
  expect((await at(alice, `http/${WEB}/notes/a.md`, { method: "DELETE" })).status).toBe(404);
  expect((await at(alice, `http/${WEB}/notes`)).status).toBe(404);
  expect((await at(alice, "http/system.files/notes/a.md")).status).toBe(404);
});

test("the caller's path rules apply: a hidden URI in the arguments is missing", async () => {
  const { alice, bob, post } = await setup();
  const peek = (token: string, uri: string) => post(token, `commands/${Peek.id}`, { uri });
  expect((await peek(alice, "resource://notes/private/p.md")).status).toBe(200);
  expect((await peek(bob, "resource://notes/a.md")).status).toBe(200);
  expect((await peek(bob, "resource://notes/private/p.md")).status).toBe(404);
});

test("a token narrowed to other exposures does not run an http command", async () => {
  const { alice, post } = await setup();
  const mcpOnly = attenuate(
    alice,
    datalog`check if operation("run"), command($c), exposed($c, "mcp");`.source,
  );
  const httpOnly = attenuate(
    alice,
    datalog`check if operation("run"), command($c), exposed($c, "http");`.source,
  );
  expect((await post(mcpOnly, `commands/${Echo.id}`, {})).status).toBe(403);
  expect((await post(httpOnly, `commands/${Echo.id}`, {})).status).toBe(200);
});
