// A visitor who signs in as somebody who is here already (statewalker/statewalker-root#1362): the
// browser's key joins that person, with what the visitor made and what others shared with it.

import { defineFragment, newCatalog } from "@statewalker/core.sdk";
import { passkeyChallenge, passkeyName } from "@statewalker/core.sdk/access/passkey";
import {
  deviceSubject,
  ENTER,
  type KeeperAsk,
  type ProofSubject,
  proofOf,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterEach, beforeEach, expect, it } from "vitest";
import { localHost } from "../src/index.js";
import { newPasskey, type TestPasskey } from "./fixtures/passkey.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: ["org.example.a"] };
const ADDRESS = "app.example";
let host: ReturnType<typeof localHost>;
beforeEach(() => {
  host = localHost(newCatalog([app], [defineFragment({ id: "org.example.a", contributes: [] })]), {
    env: { AUTH_DEV: "0", AUTH_HOST: ADDRESS, AUTH_SETUP: "1", AUTH_OPEN: "1" },
  });
});
afterEach(() => host.close());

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
const challenge = async () => (await post("/auth/challenge", {})).body.challenge as string;
const prove = async (
  path: string,
  key: PersonKey,
  purpose: ProofSubject["purpose"],
  subject: string,
  body: object = {},
) => {
  const given = await challenge();
  const signature = await proofOf(key, { purpose, host: ADDRESS, subject, challenge: given });
  return post(path, { ...body, person: key.id, challenge: given, signature });
};
const enter = (key: PersonKey) => prove("/auth/enter", key, "enroll", ENTER);
const signIn = (name: string, key: PersonKey) =>
  prove("/auth/sign-in", key, "sign-in", name, { name });
const device = (
  path: string,
  name: string,
  key: PersonKey,
  what: Parameters<typeof deviceSubject>[0],
  about: string,
  body: object,
) => prove(path, key, "device", deviceSubject(what, name, about), { name, ...body });
const keeper = (ask: KeeperAsk, about = "") =>
  device("/auth/people", "ann", ann, ask, about, { ask, about });
const addPasskey = async (name: string, key: PersonKey) => {
  const passkey = newPasskey(ADDRESS);
  const made = passkey.made;
  const added = await device(
    "/auth/passkeys/add",
    name,
    key,
    "add-passkey",
    await passkeyName(made),
    made,
  );
  expect(added.status).toBe(200);
  return passkey;
};
/** The browser of `key` signs in as `name`, with a passkey of theirs. */
const signInWith = async (passkey: TestPasskey, name: string, key: PersonKey) => {
  const given = await challenge();
  const asked = await passkeyChallenge({ host: ADDRESS, device: key.id, challenge: given });
  const proof = passkey.sign(asked);
  const body = { name, ...proof, device: key.id, challenge: given };
  expect((await post("/auth/passkeys/open", body)).status).toBe(200);
  return signIn(name, key);
};
const api = (token: string, id: string, method: string, ...args: unknown[]) =>
  post(`/runtimes/${id}/api/${method}`, { args }, token);
const create = (token: string, id: string) =>
  api(token, id, "create", { id, owner: id.split("/")[0], application: app.id });
const applications = async (token: string) =>
  (await ask("GET", "/applications", undefined, token)).body.applications as {
    runtime: string;
    owner: string;
    mine: boolean;
  }[];

let ann: PersonKey;
let annToken: string;
let passkey: TestPasskey;
beforeEach(async () => {
  ann = await generatePersonKey();
  annToken = (await prove("/auth/setup", ann, "enroll", setupSubject("ann"), { name: "ann" })).body
    .token;
  passkey = await addPasskey("ann", ann);
});

it("a visitor who signs in as somebody brings their applications, and what was shared with them", async () => {
  const mine = await generatePersonKey();
  const visitor = (await enter(mine)).body;
  await create(visitor.token, `${visitor.name}/one`);
  await create(annToken, "ann/work");
  const other = (await enter(await generatePersonKey())).body;
  await create(other.token, `${other.name}/theirs`);
  await api(other.token, `${other.name}/theirs`, "share", visitor.name, "editor");
  expect(await applications(visitor.token)).toHaveLength(2);

  const signed = await signInWith(passkey, "ann", mine);
  expect(signed.body).toMatchObject({ name: "ann", added: visitor.name, also: [visitor.name] });
  const all = await applications(signed.body.token);
  expect(all.map((a) => [a.runtime, a.owner, a.mine]).sort()).toEqual(
    [
      [`${visitor.name}/one`, "ann", true],
      ["ann/work", "ann", true],
      [`${other.name}/theirs`, other.name, false],
    ].sort(),
  );
  // told once; from her own browser she has them too
  expect((await signIn("ann", mine)).body.added).toBeUndefined();
  const home = (await signIn("ann", ann)).body.token;
  expect(await applications(home)).toHaveLength(3);
  // she is their owner
  expect((await api(home, `${visitor.name}/one`, "rename", "Mine")).status).toBe(200);
  expect((await api(home, `${other.name}/theirs`, "leaveRuntime")).status).toBe(200);
  expect(await applications(home)).toHaveLength(2);
  expect((await api(home, `${visitor.name}/one`, "removeRuntime")).status).toBe(200);
});

it("the visitor's name opens nothing any more, and is nobody else's", async () => {
  const mine = await generatePersonKey();
  const { name } = (await enter(mine)).body;
  await signInWith(passkey, "ann", mine);
  expect((await signIn(name, mine)).status).toBe(401);
  expect((await enter(mine)).status).toBe(422);
  const people = (await keeper("people")).body.people.map((p: { name: string }) => p.name);
  expect(people).toEqual(["ann"]);
  for (const what of ["trust", "block", "invite-person", "renew-person"] as const)
    expect((await keeper(what, name)).status).toBe(404);

  // the browser is lost: its key opens neither name
  const gone = { device: mine.id };
  expect((await device("/auth/devices/remove", "ann", ann, "remove", mine.id, gone)).status).toBe(
    200,
  );
  expect((await signIn("ann", mine)).status).toBe(401);
  expect((await signIn(name, mine)).status).toBe(401);
  expect((await enter(mine)).status).toBe(422);
  // and the applications stay hers
  expect((await signIn("ann", ann)).body.also).toEqual([name]);
});

it("somebody who can come back by themselves stays who they are", async () => {
  const mine = await generatePersonKey();
  const { name, token } = (await enter(mine)).body;
  await create(token, `${name}/one`);
  await addPasskey(name, mine); // a person from now on, with all that was theirs
  expect(await applications((await signIn(name, mine)).body.token)).toHaveLength(1);
  const signed = (await signInWith(passkey, "ann", mine)).body;
  expect(signed.added).toBeUndefined();
  expect(await applications(signed.token)).toEqual([]);
  expect((await signIn(name, mine)).status).toBe(200);
});

it("a blocked visitor brings nothing, and a blocked person's visitors are blocked with them", async () => {
  const mine = await generatePersonKey();
  const { name, token } = (await enter(mine)).body;
  await create(token, `${name}/one`);
  await keeper("block", name);
  expect((await signInWith(passkey, "ann", mine)).body.added).toBeUndefined();

  const bob = await generatePersonKey();
  const bobs = (await enter(bob)).body.name;
  const his = await addPasskey(bobs, bob);
  const second = await generatePersonKey();
  const late = (await enter(second)).body.name;
  expect((await signInWith(his, bobs, second)).body.added).toBe(late);
  await keeper("block", bobs);
  expect((await signIn(bobs, second)).status).toBe(403);
  expect((await signIn(late, second)).status).not.toBe(200);
});
