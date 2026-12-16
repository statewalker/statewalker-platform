// The edge (@statewalker/core.edge) and the methods each Durable Object answers (core.app-runtime rpc.ts):
// only the app runtime's public methods and its content route are reachable from outside; the
// profile and the fragment instances only through their runtime; the debug routes only when the
// edge serves them. The in-process host answers through the same edge as the Worker.

import { localHost } from "@statewalker/core.host.node";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { ReadFile } from "../fragments/system.files/api.ts";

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
    expect((await res.json()).error, path).toMatch(/No method/);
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
