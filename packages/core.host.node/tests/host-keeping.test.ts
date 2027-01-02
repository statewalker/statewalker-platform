// What a keeper sees and deletes: everybody's applications, keys and accounts, and the visitors who
// never came back (statewalker/statewalker-root#1364).

import { defineFragment, newCatalog } from "@statewalker/core.sdk";
import { passkeyName } from "@statewalker/core.sdk/access/passkey";
import {
  deviceSubject,
  ENTER,
  type KeeperAsk,
  type ProofSubject,
  proofOf,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { issueInvite } from "@statewalker/core.sdk/access/tokens";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localHost } from "../src/index.js";
import { newPasskey } from "./fixtures/passkey.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: ["org.example.a"] };
const ADDRESS = "app.example";
const DAY = 24 * 60 * 60 * 1000;
let host: ReturnType<typeof localHost>;

const ask = async (method: string, path: string, body?: object, token?: string) => {
  const res = await host.fetch(
    new Request(`http://${ADDRESS}${path}`, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  // biome-ignore lint/suspicious/noExplicitAny: a JSON reply
  return { status: res.status, body: (await res.json()) as any };
};
const post = (path: string, body: object, token?: string) => ask("POST", path, body, token);
const prove = async (
  path: string,
  key: PersonKey,
  purpose: ProofSubject["purpose"],
  subject: string,
  body: object = {},
) => {
  const { challenge } = (await post("/auth/challenge", {})).body;
  const signature = await proofOf(key, { purpose, host: ADDRESS, subject, challenge });
  return post(path, { ...body, person: key.id, challenge, signature });
};
const enter = async (key: PersonKey) => (await prove("/auth/enter", key, "enroll", ENTER)).body;
const as = (name: string, key: PersonKey) => (what: KeeperAsk, given: string | object) => {
  const about = typeof given === "string" ? given : JSON.stringify(given);
  return prove("/auth/people", key, "device", deviceSubject(what, name, about), {
    ...{ name, ask: what, about },
  });
};
const api = (token: string, id: string, method: string, ...args: unknown[]) =>
  post(`/runtimes/${id}/api/${method}`, { args }, token);
const create = (token: string, id: string) =>
  api(token, id, "create", { id, owner: id.split("/")[0], application: app.id });
const listed = async (token: string) =>
  (await ask("GET", "/applications", undefined, token)).body.applications.map(
    (a: { runtime: string }) => a.runtime,
  );

let ann: PersonKey;
let annToken: string;
let keeper: ReturnType<typeof as>;
const find = async (search = "") =>
  (await keeper("applications", { search })).body.found as {
    total: number;
    applications: { id: string; runtime: string; owner: string; members: string[] }[];
  };
const people = async (by = keeper) =>
  (await by("people", "")).body.people as {
    name: string;
    applications: number;
    keys: { key: string; kind: string }[];
  }[];
beforeEach(async () => {
  host = localHost(newCatalog([app], [defineFragment({ id: "org.example.a", contributes: [] })]), {
    env: { AUTH_DEV: "0", AUTH_HOST: ADDRESS, AUTH_SETUP: "1", AUTH_OPEN: "1", AUTH_INVITES: "1" },
  });
  ann = await generatePersonKey();
  const signed = await prove("/auth/setup", ann, "enroll", setupSubject("ann"), { name: "ann" });
  annToken = signed.body.token;
  keeper = as("ann", ann);
});
afterEach(() => {
  vi.useRealTimers();
  host.close();
});

it("a keeper finds everybody's applications, and nobody else does", async () => {
  const key = await generatePersonKey();
  const visitor = await enter(key);
  await create(visitor.token, `${visitor.name}/one`);
  await create(annToken, "ann/work");
  await api(annToken, "ann/work", "share", visitor.name, "viewer");
  expect((await find()).total).toBe(2);
  expect((await find("WORK")).total).toBe(1);
  // as a member too; what has a meaning in SQL has none here
  expect((await find(visitor.name)).total).toBe(2);
  expect((await find("%")).total).toBe(0);
  expect((await find("'")).total).toBe(0);
  const [mine] = (await find("ann/work")).applications;
  expect(mine).toMatchObject({ owner: "ann", members: [visitor.name] });
  for (const what of ["applications", "clean-up", "delete-application", "clean-nightly"] as const)
    expect(
      (await as(visitor.name, key)(what, { days: 1, now: true, id: mine?.id, forGood: true }))
        .status,
    ).toBe(403);
  expect((await as(visitor.name, key)("delete-person", "ann")).status).toBe(403);
  expect((await find()).total).toBe(2);
});

it("deletes an application: its owner restores it, or nobody", async () => {
  const visitor = await enter(await generatePersonKey());
  await create(visitor.token, `${visitor.name}/one`);
  const [one] = (await find()).applications;
  expect((await keeper("delete-application", { id: one?.id, forGood: false })).status).toBe(200);
  expect(await listed(visitor.token)).toEqual([]);
  expect((await api(visitor.token, `${visitor.name}/one`, "restoreRuntime")).status).toBe(200);
  expect(await listed(visitor.token)).toHaveLength(1);
  expect((await keeper("delete-application", { id: one?.id, forGood: true })).status).toBe(200);
  expect((await find()).total).toBe(0);
  await host.runAlarms();
  expect((await keeper("delete-application", { id: one?.id, forGood: true })).status).toBe(404);
  expect((await keeper("delete-application", { id: "'", forGood: true })).status).toBe(400);
});

it("deletes a person with what they own, and their access to what others own", async () => {
  const key = await generatePersonKey();
  const visitor = await enter(key);
  await create(visitor.token, `${visitor.name}/one`);
  await create(annToken, "ann/work");
  await api(annToken, "ann/work", "share", visitor.name, "editor");
  expect((await keeper("delete-person", visitor.name)).status).toBe(200);
  expect((await people()).map((p) => p.name)).toEqual(["ann"]);
  expect((await find()).applications).toMatchObject([{ runtime: "ann/work", members: [] }]);
  // the token they still have opens nothing of it
  expect((await api(visitor.token, "ann/work", "describe")).status).toBe(403);
  // the browser comes back as somebody new
  const again = await enter(key);
  expect(again.name).toBeDefined();
  expect(await listed(again.token)).toEqual([]);
  expect((await keeper("delete-person", "ann")).status).toBe(409);
  expect((await keeper("delete-person", "nobody")).status).toBe(404);
});

it("shows the keys of everybody, and removes one", async () => {
  const key = await generatePersonKey();
  const visitor = await enter(key);
  const its = (await people()).find((p) => p.name === visitor.name)?.keys;
  expect(its).toMatchObject([{ key: key.id, kind: "device" }]);
  const remove = (person: string, k: string) => keeper("remove-key", { person, key: k });
  expect((await remove(visitor.name, key.id)).status).toBe(409); // the only one
  const { made } = newPasskey(ADDRESS);
  const subject = deviceSubject("add-passkey", visitor.name, await passkeyName(made));
  const given = { name: visitor.name, ...made };
  expect((await prove("/auth/passkeys/add", key, "device", subject, given)).status).toBe(200);
  const keysOf = async () => (await people()).find((p) => p.name === visitor.name)?.keys;
  expect(await keysOf()).toHaveLength(2);
  expect((await remove(visitor.name, made.id)).status).toBe(200);
  expect(await keysOf()).toMatchObject([{ key: key.id }]);
});

it("cleans up after visitors who did not come back, by hand and every night", async () => {
  const gone = await enter(await generatePersonKey());
  await create(gone.token, `${gone.name}/one`);
  const known = await enter(await generatePersonKey());
  await keeper("trust", known.name);
  await create(annToken, "ann/work");
  const at = Date.now();
  expect((await keeper("clean-up", { days: 30 })).body.idle).toEqual([]);
  vi.useFakeTimers({ toFake: ["Date"], now: at + 31 * DAY });
  const back = await enter(await generatePersonKey());
  // what would go first
  expect((await keeper("clean-up", { days: 30 })).body.idle).toMatchObject([
    { name: gone.name, applications: 1 },
  ]);
  expect(await people()).toHaveLength(4);
  expect((await keeper("clean-nightly", { days: 30 })).body.cleanAfter).toBe(30);
  await host.runAlarms(Date.now() + DAY);
  await host.runAlarms(Date.now() + DAY);
  expect((await people()).map((p) => p.name).sort()).toEqual(["ann", known.name, back.name].sort());
  expect((await find()).applications).toMatchObject([{ runtime: "ann/work" }]);
  expect((await keeper("clean-nightly", { days: null })).body.cleanAfter).toBeUndefined();
  for (const days of [0, 1.5, "1", -3])
    expect((await keeper("clean-up", { days, now: true })).status).toBe(400);
});

it("the token of a deleted person makes nothing, and nobody gets the name until it ends", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const key = await generatePersonKey();
  const { name, token } = await enter(key);
  expect((await keeper("delete-person", name)).status).toBe(200);
  expect((await create(token, `${name}/again`)).status).toBe(403);
  expect((await find()).total).toBe(0);
  expect((await post("/auth/invite", { runtime: `${name}/again` }, token)).status).not.toBe(200);
  expect((await keeper("invite-person", name)).status).toBe(409);
  expect((await enter(key)).name).not.toBe(name);
  vi.setSystemTime(Date.now() + 61 * 60_000);
  expect((await keeper("invite-person", name)).status).toBe(200);
});

it("somebody deleted does not come back: not as the first visitor, nor by an invite from before", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const take = (invite: string, key: PersonKey) =>
    prove("/auth/enroll", key, "enroll", invite, { invite });
  const bob = await generatePersonKey();
  const { invite } = (await keeper("invite-keeper", "bob")).body;
  await create(annToken, "ann/one");
  await create(annToken, "ann/two");
  const toCarl = async (runtime: string) =>
    (await post("/auth/invite", { runtime, name: "carl", role: "editor" }, annToken)).body.invite;
  const [one, two] = [await toCarl("ann/one"), await toCarl("ann/two")];
  expect((await take(invite, bob)).status).toBe(200);
  const carl = await generatePersonKey();
  expect((await take(one, carl)).status).toBe(200);
  vi.setSystemTime(Date.now() + 2000);
  const byBob = as("bob", bob);
  await byBob("block", "carl");
  expect((await byBob("delete-person", "carl")).status).toBe(200);
  // used and not used, now and when their token has ended
  for (const wait of [0, 61 * 60_000]) {
    vi.setSystemTime(Date.now() + wait);
    for (const link of [one, two]) expect((await take(link, carl)).status).toBe(410);
  }
  expect((await byBob("delete-person", "ann")).status).toBe(200);
  const again = { name: "ann" };
  expect((await prove("/auth/setup", ann, "enroll", setupSubject("ann"), again)).status).toBe(409);
  expect((await people(byBob)).map((p) => p.name)).toEqual(["bob"]);
  // a new invite works
  const fresh = (await byBob("invite-person", "carl")).body.invite;
  expect((await take(fresh, carl)).status).toBe(200);
});

it("an operator's long invite brings nobody back either, however long ago they were deleted", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const secret = host.env.AUTH_SECRET_KEY as string;
  const invite = issueInvite(secret, "bob", { ttl: 90 * DAY });
  const bob = await generatePersonKey();
  const take = () => prove("/auth/enroll", bob, "enroll", invite, { invite });
  expect((await take()).status).toBe(200);
  expect((await keeper("delete-person", "bob")).status).toBe(200);
  vi.setSystemTime(Date.now() + 32 * DAY);
  const other = await enter(await generatePersonKey());
  expect((await keeper("delete-person", other.name)).status).toBe(200);
  expect((await take()).status).toBe(410);
});

it("leaves visitors who share an application with somebody known", async () => {
  const [one, two, three] = [
    await enter(await generatePersonKey()),
    await enter(await generatePersonKey()),
    await enter(await generatePersonKey()),
  ];
  for (const { token, name } of [one, two]) await create(token, `${name}/shared`);
  await api(one.token, `${one.name}/shared`, "share", "ann", "editor");
  await api(two.token, `${two.name}/shared`, "share", three.name, "editor");
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * DAY });
  const { idle } = (await keeper("clean-up", { days: 30 })).body;
  expect(idle.map((i: { name: string }) => i.name).sort()).toEqual([two.name, three.name].sort());
  // whoever's share ends with the other's account has had a change today: they go the next time
  await keeper("clean-up", { days: 30, now: true });
  expect((await people()).map((p) => p.name)).toContain(one.name);
  expect((await find(one.name)).total).toBe(1);
});

it("tells a keeper the limits that hold", async () => {
  const limits = async () => (await keeper("people", "")).body.limits;
  expect(await limits()).toMatchObject({
    visitor: { applications: 3 },
    person: { applications: 20 },
  });
  const set = { visitor: { applications: 1 }, person: {} };
  expect((await keeper("limits", set)).body.limits).toEqual(set);
  expect(await limits()).toEqual(set);
});
