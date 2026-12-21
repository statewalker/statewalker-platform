// The edge (@statewalker/core.app-runtime/edge) and the methods each Durable Object answers (core.app-runtime rpc.ts):
// only the app runtime's public methods and its content route are reachable from outside; the
// profile and the fragment instances only through their runtime; the debug routes only when the
// edge serves them. The in-process host answers through the same edge as the Worker.

import { localHost } from "@statewalker/core.host.node";
import { ReadFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

const RT = "alice/files";
const APP = "org.statewalker.app.files";

async function edgeOf(debug: boolean) {
  const h = localHost(catalog, { debug });
  const headers = { authorization: `Bearer ${await h.login("alice")}` };
  const post = (path: string, name: string, args: unknown[] = []) =>
    h.fetch(
      new Request(`http://local${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name, args }),
      }),
    );
  const content = (uri: string, init: RequestInit = {}) =>
    h.fetch(
      new Request(
        `http://local/api/runtime/content?name=${encodeURIComponent(RT)}&uri=${encodeURIComponent(uri)}`,
        { ...init, headers },
      ),
    );
  return { h, post, content };
}

test("only the runtime's public methods answer; the profile and fragments have no route", async () => {
  const { post } = await edgeOf(false);
  expect(
    (await post("/api/runtime/create", RT, [{ id: RT, owner: "alice", application: APP }])).status,
  ).toBe(200);
  expect(
    await (
      await post("/api/runtime/run", RT, ["system.files/list", { uri: "resource://notes" }])
    ).json(),
  ).toMatchObject({
    value: { entries: [] },
  });

  for (const path of [
    "/api/profile/dump", // a user's disk
    "/api/profile/vaultDelete",
    "/api/fragment/invoke", // a fragment's server half, bypassing its runtime
    "/api/runtime/call", // any adapter's method
    "/api/runtime/serveStorage",
    "/debug/profile/dump", // no debug routes on this edge
    "/debug/runtime/call",
  ])
    expect(
      (await post(path, path.includes("fragment") ? `${RT}/system.files` : "alice")).status,
      path,
    ).toBe(404);
});

test("the debug routes answer only the methods a kind lists", async () => {
  const { post } = await edgeOf(true);
  await post("/api/runtime/create", RT, [{ id: RT, owner: "alice", application: APP }]);
  expect((await post("/debug/profile/dump", "alice")).status).toBe(200);
  for (const [path, name] of [
    ["/debug/profile/constructor", "alice"],
    ["/debug/runtime/serveStorage", RT],
    ["/debug/runtime/kv", RT], // a field, not a method
  ]) {
    const res = await post(path, name, []);
    expect(res.status, path).toBe(500);
    expect((await res.json()).error, path).toMatchObject({
      code: "internal",
      message: expect.stringMatching(/No method/),
    });
  }
});

test("a Durable Object refuses an unlisted method on every call, not only at the edge", async () => {
  const { h } = await edgeOf(false);
  await expect(h.api("runtime", RT, "serveStorage")).rejects.toThrow(/No method "serveStorage"/);
  await expect(h.api("profile", "alice", "kv")).rejects.toThrow(/No method/);
});

test("the content route: a resource's bytes in and out, typed; none is 404", async () => {
  const { h, post, content } = await edgeOf(false);
  await post("/api/runtime/create", RT, [{ id: RT, owner: "alice", application: APP }]);
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]);

  expect((await content("resource://notes/pic.png", { method: "PUT", body: bytes })).status).toBe(
    204,
  );
  const res = await content("resource://notes/pic.png");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
  // written through the runtime: its commands see it
  const read = (await h.api("runtime", RT, "run", ReadFile.id, {
    uri: "resource://notes/pic.png",
    encoding: "base64",
  })) as { size: number };
  expect(read.size).toBe(bytes.length);

  expect((await content("resource://notes/missing.png")).status).toBe(404);
  expect((await content("resource://notes/pic.png", { method: "DELETE" })).status).toBe(405);
});

test("one prefix (root#834): the API, the content route and the path rules alike under /runtimes/<user>/<name>/", async () => {
  const { h } = await edgeOf(false);
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const at = (token: string, path: string, init: RequestInit = {}) =>
    h.fetch(
      new Request(`http://local/runtimes/alice/files/${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}` },
      }),
    );
  const api = (token: string, method: string, ...args: unknown[]) =>
    at(token, `api/${method}`, { method: "POST", body: JSON.stringify({ args }) });

  expect((await api(alice, "create", { id: RT, owner: "alice", application: APP })).status).toBe(
    200,
  );
  expect((await api(alice, "share", "bob", "viewer")).status).toBe(200);
  const rules = [{ path: "resource://notes/private", mode: "hidden", role: "viewer" }];
  expect((await api(alice, "setRules", rules)).status).toBe(200);
  for (const [uri, text] of [
    ["resource://notes/a.md", "# A"],
    ["resource://notes/private/b.md", "# B"],
  ])
    expect(
      (await at(alice, `content?uri=${encodeURIComponent(uri)}`, { method: "PUT", body: text }))
        .status,
    ).toBe(204);

  // the owner reads both; the viewer the open one only, by the prefix and by the old route alike
  const read = (token: string, uri: string) => at(token, `content?uri=${encodeURIComponent(uri)}`);
  expect(await (await read(alice, "resource://notes/private/b.md")).text()).toBe("# B");
  expect(await (await read(bob, "resource://notes/a.md")).text()).toBe("# A");
  expect((await read(bob, "resource://notes/private/b.md")).status).toBe(404);
  const old = await h.fetch(
    new Request(
      `http://local/api/runtime/content?name=${encodeURIComponent(RT)}&uri=${encodeURIComponent("resource://notes/private/b.md")}`,
      { headers: { authorization: `Bearer ${bob}` } },
    ),
  );
  expect(old.status).toBe(404);
  // a viewer writes nothing, by either route
  expect(
    (await at(bob, "content?uri=resource%3A%2F%2Fnotes%2Fc.md", { method: "PUT", body: "x" }))
      .status,
  ).toBe(403);
  const listed = await (
    await api(bob, "run", "system.files/list", { uri: "resource://notes" })
  ).json();
  expect(listed.value.entries.map((e: { name: string }) => e.name).sort()).toEqual(["a.md"]);

  // attach under the prefix
  expect((await at(alice, "attach", { method: "POST", body: "{}" })).status).toBe(200);
});
