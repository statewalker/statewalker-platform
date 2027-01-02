// A host's list of applications (statewalker/statewalker-root#1360): each has an ID and a name, and
// a person sees those they may open.

import { defineFragment, newCatalog } from "@statewalker/core.sdk";
import { afterEach, beforeEach, expect, it } from "vitest";
import { localHost } from "../src/index.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: ["org.example.a"] };
let host: ReturnType<typeof localHost>;
beforeEach(() => {
  host = localHost(newCatalog([app], [defineFragment({ id: "org.example.a", contributes: [] })]));
});
afterEach(() => host.close());

const ask = async (method: string, path: string, token = "", body?: object) => {
  const res = await host.fetch(
    new Request(`http://app.example${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  // biome-ignore lint/suspicious/noExplicitAny: a JSON reply
  return { status: res.status, body: (await res.json()) as any };
};
const signIn = async (user: string) =>
  (await ask("POST", "/auth/dev-login", "", { user })).body.token as string;
const api = (token: string, id: string, method: string, ...args: unknown[]) =>
  ask("POST", `/runtimes/${id}/api/${method}`, token, { args });
const create = (token: string, id: string) =>
  api(token, id, "create", { id, owner: id.split("/")[0], application: app.id });
const list = async (token: string) => (await ask("GET", "/applications", token)).body.applications;

it("gives each application an ID and a name that its owner changes", async () => {
  const ann = await signIn("ann");
  await create(ann, "ann/notes");
  await create(ann, "ann/abcdefgh1234");
  const all = await list(ann);
  expect(all).toHaveLength(2);
  const one = all.find((a: { runtime: string }) => a.runtime === "ann/notes");
  expect(one).toMatchObject({ kind: app.id, owner: "ann", role: "owner", others: 0 });
  expect(one.id).toMatch(/^[a-z0-9]{12}$/);
  expect(one.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  // an address that ends in an ID has that ID
  expect(all.map((a: { id: string }) => a.id)).toContain("abcdefgh1234");

  const renamed = await api(ann, "ann/notes", "rename", "  My \n notes ");
  expect(renamed.body.value).toEqual({ id: one.id, name: "My notes" });
  expect((await api(ann, "ann/notes", "describe")).body.value.listed).toMatchObject({
    id: one.id,
    name: "My notes",
  });
  expect((await ask("GET", `/applications/${one.id}`, ann)).body).toMatchObject({
    name: "My notes",
    runtime: "ann/notes",
  });
  for (const name of ["", "   ", "x".repeat(81), 7])
    expect((await api(ann, "ann/notes", "rename", name)).status).toBe(400);
});

it("lists an application for those who may open it, and for nobody else", async () => {
  const [ann, bob] = [await signIn("ann"), await signIn("bob")];
  await create(ann, "ann/one");
  const [{ id }] = await list(ann);
  expect(await list(bob)).toEqual([]);
  expect((await ask("GET", `/applications/${id}`, bob)).status).toBe(404);
  expect((await ask("GET", "/applications/zzzzzzzzzzzz", bob)).status).toBe(404);
  expect((await ask("GET", "/applications")).status).toBe(401);

  await api(ann, "ann/one", "share", "bob", "editor");
  expect(await list(bob)).toMatchObject([{ id, role: "editor", owner: "ann", others: 1 }]);
  expect((await api(bob, "ann/one", "rename", "Mine")).status).toBe(403);
  await api(ann, "ann/one", "share", "bob", null);
  expect(await list(bob)).toEqual([]);
});

it("takes a removed application off the list, and back on it", async () => {
  const ann = await signIn("ann");
  await create(ann, "ann/one");
  const [before] = await list(ann);
  await api(ann, "ann/one", "removeRuntime");
  expect(await list(ann)).toEqual([]);
  await api(ann, "ann/one", "restoreRuntime");
  expect(await list(ann)).toMatchObject([{ id: before.id, name: before.name }]);
});

it("finds an application that was there before the list", async () => {
  const ann = await signIn("ann");
  await create(ann, "ann/old");
  await host.api("profile", "host:people", "hostForgetApplication", "ann/old");
  expect(await list(ann)).toMatchObject([{ runtime: "ann/old" }]);
});

it("gives no ID twice: the one an application brings is its own only where it is free", async () => {
  const [ann, bob] = [await signIn("ann"), await signIn("bob")];
  await create(ann, "ann/abcdefgh1234");
  await create(bob, "bob/abcdefgh1234");
  const [[anns], [bobs]] = [await list(ann), await list(bob)];
  expect(anns.id).toBe("abcdefgh1234");
  expect(bobs.id).not.toBe(anns.id);
});

it("its owner deletes it: to restore it later, or for good at once", async () => {
  const [ann, bob] = [await signIn("ann"), await signIn("bob")];
  await create(ann, "ann/one");
  await api(ann, "ann/one", "share", "bob", "viewer");
  const all = async (token: string) => (await ask("GET", "/applications", token)).body;
  expect((await all(ann)).applications[0]).toMatchObject({ mine: true, members: ["bob"] });
  // who else has it is its owners' to know
  expect((await all(bob)).applications[0]).toMatchObject({ mine: false, others: 1 });
  expect((await all(bob)).applications[0].members).toBeUndefined();

  expect((await api(bob, "ann/one", "removeRuntime", { forGood: true })).status).toBe(403);
  await api(ann, "ann/one", "removeRuntime");
  const gone = await all(ann);
  expect(gone).toMatchObject({ applications: [], restorableDays: 30 });
  expect(gone.deleted).toEqual([expect.objectContaining({ runtime: "ann/one" })]);
  expect(gone.deleted[0].removed).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  expect(await all(bob)).toMatchObject({ applications: [], deleted: [] });
  expect((await api(bob, "ann/one", "removeRuntime", { forGood: true })).status).toBe(403);
  await api(ann, "ann/one", "restoreRuntime");
  expect((await all(bob)).applications).toHaveLength(1);

  // one deleted before is deleted for good as well
  await api(ann, "ann/one", "removeRuntime");
  expect((await api(ann, "ann/one", "removeRuntime", { forGood: true })).status).toBe(200);
  expect(await all(ann)).toMatchObject({ applications: [], deleted: [] });
  expect((await api(ann, "ann/one", "restoreRuntime")).status).not.toBe(200);
  // nothing is left at its address: a new one starts there, with nobody else in it
  await expect.poll(async () => (await create(ann, "ann/one")).status).toBe(200);
  expect((await all(ann)).applications[0]).toMatchObject({ others: 0 });
  expect((await all(ann)).applications[0].id).not.toBe(gone.deleted[0].id);
});

it("a member leaves it, which changes nothing for the others; its owner can't", async () => {
  const [ann, bob, cleo] = [await signIn("ann"), await signIn("bob"), await signIn("cleo")];
  await create(ann, "ann/one");
  for (const who of ["bob", "cleo"]) await api(ann, "ann/one", "share", who, "viewer");
  expect((await api(bob, "ann/one", "leaveRuntime")).status).toBe(200);
  expect(await list(bob)).toEqual([]);
  expect((await api(bob, "ann/one", "describe")).status).toBe(403);
  expect(await list(cleo)).toHaveLength(1);
  expect((await list(ann))[0]).toMatchObject({ others: 1, members: ["cleo"] });
  expect((await api(ann, "ann/one", "leaveRuntime")).status).toBe(403);
});
