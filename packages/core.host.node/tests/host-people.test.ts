// The people of a host: its first visitor keeps it, invites the others, and blocks them
// (statewalker/statewalker-root#1335, #1336).

import { PEOPLE } from "@statewalker/core.host";
import { newCatalog } from "@statewalker/core.sdk";
import {
  deviceSubject,
  type KeeperAsk,
  type ProofSubject,
  proofOf,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { issueInvite } from "@statewalker/core.sdk/access/tokens";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterEach, beforeEach, expect, it } from "vitest";
import { localHost } from "../src/index.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [] };
let host: ReturnType<typeof localHost>;
let secret: string;
const open = (env: Record<string, string> = { AUTH_SETUP: "1" }) => {
  host = localHost(newCatalog([app], []), {
    env: { AUTH_DEV: "0", AUTH_HOST: "app.example", ...env },
  });
  secret = host.env.AUTH_SECRET_KEY as string;
};
beforeEach(() => open());
afterEach(() => host.close());

const post = async (path: string, body: object, token?: string) => {
  const res = await host.fetch(
    new Request(`http://app.example${path}`, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body),
    }),
  );
  // biome-ignore lint/suspicious/noExplicitAny: a JSON reply
  return { status: res.status, body: (await res.json()) as any };
};
const prove = async (
  path: string,
  key: PersonKey,
  purpose: ProofSubject["purpose"],
  subject: string,
  body: object,
) => {
  const { challenge } = (await post("/auth/challenge", {})).body;
  const signature = await proofOf(key, { purpose, host: "app.example", subject, challenge });
  return post(path, { ...body, person: key.id, challenge, signature });
};
const setUp = (name: string, key: PersonKey) =>
  prove("/auth/setup", key, "enroll", setupSubject(name), { name });
const enroll = (key: PersonKey, invite: string) =>
  prove("/auth/enroll", key, "enroll", invite, { invite });
const signIn = (name: string, key: PersonKey) =>
  prove("/auth/sign-in", key, "sign-in", name, { name });
const asks = (name: string, key: PersonKey, ask: KeeperAsk, about = "") =>
  prove("/auth/people", key, "device", deviceSubject(ask, name, about), { name, ask, about });
const offered = async () => {
  const res = await host.fetch(new Request("http://app.example/.well-known/host.json"));
  return (await res.json()).auth.setup;
};
const key = generatePersonKey;
/** Ann keeps the host, and bob came by her invite. */
const both = async () => {
  const [ann, bob] = [await key(), await key()];
  await setUp("ann", ann);
  const { invite } = (await asks("ann", ann, "invite-person", "bob")).body;
  expect((await enroll(bob, invite)).status).toBe(200);
  return { ann, bob };
};

it("takes its first visitor as its keeper, and nobody after", async () => {
  expect(await offered()).toBe("/auth/setup");
  const ann = await key();
  const first = await setUp("ann", ann);
  expect(first).toMatchObject({ status: 200, body: { name: "ann", keeper: true } });
  expect(await offered()).toBeUndefined();
  expect((await setUp("bob", await key())).status).toBe(409);
  expect((await setUp("ann", await key())).status).toBe(409);
  // her answer was lost: she asks again
  expect((await setUp("ann", ann)).status).toBe(200);
  expect((await signIn("ann", ann)).body).toMatchObject({ name: "ann", keeper: true });
});

it("has one keeper when two come at once", async () => {
  const keys = [await key(), await key()];
  const came = await Promise.all([
    setUp("ann", keys[0] as PersonKey),
    setUp("bob", keys[1] as PersonKey),
  ]);
  expect(came.map((c) => c.status).sort()).toEqual([200, 409]);
});

it("waits for a first visitor who was cut off, and for nobody else", async () => {
  // the server ended after it took her claim, before her key opened the name
  const ann = await key();
  expect(await host.api("profile", PEOPLE, "hostClaim", "ann", ann.id)).toBe(true);
  expect(await offered()).toBe("/auth/setup");
  expect((await setUp("bob", await key())).status).toBe(409);
  expect((await setUp("ann", await key())).status).toBe(409);
  expect((await setUp("ann", ann)).body).toMatchObject({ name: "ann", keeper: true });
  expect(await offered()).toBeUndefined();
});

it("takes a first visitor's proof once, and keeps nothing of who comes too late", async () => {
  const ann = await key();
  const { challenge } = (await post("/auth/challenge", {})).body;
  const what = { purpose: "enroll", host: "app.example", subject: setupSubject("ann"), challenge };
  const signature = await proofOf(ann, what as ProofSubject);
  const sent = { name: "ann", person: ann.id, challenge, signature };
  expect((await post("/auth/setup", sent)).status).toBe(200);
  expect((await post("/auth/setup", sent)).status).toBe(401);
  const zoe = await key();
  expect((await setUp("zoe", zoe)).status).toBe(409);
  expect(await host.api("profile", "zoe", "dump")).toEqual({});
});

it("is not taken by a visitor where the settings do not say so, nor after somebody came", async () => {
  await host.close();
  open({});
  expect(await offered()).toBeUndefined();
  expect((await setUp("ann", await key())).status).toBe(409);
  await host.close();
  open();
  await enroll(await key(), issueInvite(secret, "ann"));
  expect(await offered()).toBeUndefined();
  expect((await setUp("bob", await key())).status).toBe(409);
});

it("needs the proof of the key that takes the name", async () => {
  const [ann, zoe] = [await key(), await key()];
  const { challenge } = (await post("/auth/challenge", {})).body;
  const what = {
    purpose: "enroll",
    host: "app.example",
    subject: setupSubject("ann"),
    challenge,
  } as const;
  const signature = await proofOf(zoe, what);
  const forged = { name: "ann", person: ann.id, challenge, signature };
  expect((await post("/auth/setup", forged)).status).toBe(401);
  expect(await offered()).toBe("/auth/setup");
});

it("makes nothing of a name that is not on its list", async () => {
  await setUp("ann", await key());
  expect((await signIn("zoe", await key())).status).toBe(401);
  expect((await post("/auth/link/state", { name: "zoe", ticket: "t" })).status).toBe(410);
  expect(await host.api("profile", "zoe", "dump")).toEqual({});
});

it("lets a keeper invite, end an invite and see who came", async () => {
  const ann = await key();
  await setUp("ann", ann);
  const made = (await asks("ann", ann, "invite-person", "bob")).body;
  expect(made.invites).toMatchObject([{ name: "bob", by: "ann" }]);
  expect((await post("/auth/invited", { invite: made.invite })).body).toEqual({
    name: "bob",
    by: "ann",
    state: "waiting",
  });
  // a second link takes the place of the first
  const again = (await asks("ann", ann, "invite-person", "bob")).body;
  const bob = await key();
  expect((await enroll(bob, made.invite)).status).toBe(410);
  const joined = await enroll(bob, again.invite);
  expect(joined.status).toBe(200);
  expect(joined.body.keeper).toBeUndefined();
  const list = (await asks("ann", ann, "people")).body;
  expect(list).toMatchObject({
    people: [{ name: "ann", keeper: true }, { name: "bob" }],
    invites: [],
  });
  expect((await asks("ann", ann, "invite-person", "bob")).status).toBe(409); // taken
  const cleo = (await asks("ann", ann, "invite-keeper", "cleo")).body;
  expect((await asks("ann", ann, "end-invite", cleo.invites[0].id)).body.invites).toEqual([]);
  expect((await enroll(await key(), cleo.invite)).status).toBe(410);
  expect((await post("/auth/invited", { invite: cleo.invite })).status).toBe(410);
});

it("obeys keepers only, and only their own key", async () => {
  const { ann, bob } = await both();
  for (const ask of ["people", "invite-person", "renew-person", "block"] as const)
    expect((await asks("bob", bob, ask, "ann")).status).toBe(403);
  expect((await asks("bob", bob, "make-keeper", "bob")).status).toBe(403);
  expect((await asks("ann", bob, "people")).status).toBe(401);
  // a proof for one thing is none for another
  const other = deviceSubject("people", "ann", "");
  const body = { name: "ann", ask: "block", about: "bob" };
  expect((await prove("/auth/people", ann, "device", other, body)).status).toBe(401);
  expect((await asks("ann", ann, "make-keeper", "bob")).status).toBe(200);
  expect((await signIn("bob", bob)).body.keeper).toBe(true);
  expect((await asks("ann", ann, "unmake-keeper", "ann")).status).toBe(200);
  expect((await asks("ann", ann, "people")).status).toBe(403);
});

it("ends the links of who is no keeper any more", async () => {
  const { ann, bob } = await both();
  await asks("ann", ann, "make-keeper", "bob");
  const zoe = (await asks("bob", bob, "invite-keeper", "zoe")).body.invite;
  const hers = (await asks("bob", bob, "renew-person", "ann")).body.invite;
  await asks("ann", ann, "unmake-keeper", "bob");
  for (const invite of [zoe, hers]) expect((await enroll(await key(), invite)).status).toBe(410);
  expect((await signIn("ann", ann)).status).toBe(200);
});

it("lets nobody in by a workspace's invite while who made it is blocked", async () => {
  await host.close();
  open({ AUTH_SETUP: "1", AUTH_INVITES: "1" });
  const { ann, bob } = await both();
  const { token } = (await signIn("bob", bob)).body;
  const RT = "bob/home";
  const create = [{ id: RT, owner: "bob", application: app.id }];
  await post("/api/runtime/create/bob/home", { name: RT, args: create }, token);
  const to = { runtime: RT, name: "zoe", role: "owner" };
  const made = await post("/auth/invite", to, token);
  expect(made.status).toBe(200);
  const { invite } = made.body;
  await asks("ann", ann, "block", "bob");
  expect((await post("/auth/invited", { invite })).status).toBe(410);
  expect((await enroll(await key(), invite)).status).toBe(410);
  await asks("ann", ann, "unblock", "bob");
  expect((await enroll(await key(), invite)).status).toBe(200);
});

it("lets nobody in who is blocked, by a keeper's link of the command either", async () => {
  const { ann, bob } = await both();
  const link = issueInvite(secret, "bob", { keeper: true });
  await asks("ann", ann, "block", "bob");
  expect((await enroll(bob, link)).status).toBe(410);
});

it("gives the place of a first visitor who never got in to nobody by a plain invite", async () => {
  await host.api("profile", PEOPLE, "hostClaim", "ann", (await key()).id);
  const plain = await enroll(await key(), issueInvite(secret, "ann"));
  expect(plain.status).toBe(200);
  expect(plain.body.keeper).toBeUndefined();
});

it("answers for a name nobody has as for one that somebody has", async () => {
  const { bob } = await both();
  for (const [path, more] of [
    ["sign-in", {}],
    ["devices", {}],
    ["people", { ask: "people" }],
    ["link/open", { link: "x" }],
    ["link/state", { ticket: "x" }],
    ["link/answer", { ticket: "x", yes: false }],
  ] as const) {
    const told = [];
    for (const name of ["ann", "nobody"]) {
      told.push(await post(`/auth/${path}`, { name, ...more }));
      told.push(await prove(`/auth/${path}`, bob, "sign-in", name, { name, ...more }));
    }
    expect(told.slice(0, 2), path).toEqual(told.slice(2));
  }
  expect(await host.api("profile", "nobody", "dump")).toEqual({});
});

it("takes the name of an invite from the invite alone", async () => {
  const ann = await key();
  await setUp("ann", ann);
  const { invite } = (await asks("ann", ann, "invite-keeper", "bob")).body;
  const named = async () =>
    prove("/auth/enroll", await key(), "enroll", invite, { invite, name: "bob" });
  expect((await named()).status).toBe(200);
  expect((await named()).status).not.toBe(200); // used
  expect(await host.api("profile", "host:nobody", "dump")).toEqual({});
});

it("keeps its last keeper", async () => {
  const { ann } = await both();
  expect((await asks("ann", ann, "unmake-keeper", "ann")).status).toBe(409);
  expect((await asks("ann", ann, "block", "ann")).status).toBe(409);
  expect((await asks("ann", ann, "block", "zoe")).status).toBe(404);
});

it("lets in nobody a keeper blocked, by any way, until they are let in again", async () => {
  const { ann, bob } = await both();
  const waiting = (await asks("ann", ann, "renew-person", "bob")).body.invite;
  await asks("ann", ann, "make-keeper", "bob");
  const his = (await asks("bob", bob, "invite-person", "zoe")).body.invite;
  expect((await asks("ann", ann, "block", "bob")).status).toBe(200);
  expect((await signIn("bob", bob)).status).toBe(403);
  expect((await asks("bob", bob, "people")).status).toBe(403);
  const devices = deviceSubject("list", "bob");
  expect((await prove("/auth/devices", bob, "device", devices, { name: "bob" })).status).toBe(403);
  expect((await enroll(await key(), waiting)).status).toBe(410);
  expect((await enroll(await key(), his)).status).toBe(410);
  const byCommand = issueInvite(secret, "bob", { recover: true });
  expect((await enroll(bob, byCommand)).status).toBe(410);
  expect((await asks("ann", ann, "renew-person", "bob")).status).toBe(409);
  // somebody who only says to be bob learns nothing of it
  expect((await signIn("bob", await key())).status).toBe(401);
  await asks("ann", ann, "unblock", "bob");
  const back = await signIn("bob", bob);
  expect(back.status).toBe(200);
  expect(back.body.keeper).toBeUndefined();
});

it("lets somebody who lost their key back in by a keeper's link", async () => {
  const { ann, bob } = await both();
  const { invite } = (await asks("ann", ann, "renew-person", "bob")).body;
  const anew = await key();
  expect((await enroll(anew, invite)).status).toBe(200);
  expect((await signIn("bob", anew)).status).toBe(200);
  expect((await signIn("bob", bob)).status).toBe(401);
});

it("takes a keeper from the server's own command, on a host that has people", async () => {
  await host.close();
  open({});
  const ann = await key();
  expect((await enroll(ann, issueInvite(secret, "ann"))).body.keeper).toBeUndefined();
  const link = issueInvite(secret, "ann", { keeper: true });
  expect((await enroll(ann, link)).body.keeper).toBe(true);
  // once: the link of a keeper who is none any more gives it to nobody
  const bob = await key();
  await enroll(bob, issueInvite(secret, "bob", { keeper: true }));
  await asks("bob", bob, "unmake-keeper", "ann");
  expect((await enroll(ann, link)).body.keeper).toBeUndefined();
  // and the name given to somebody else does not bring it along
  const next = await key();
  const given = await enroll(next, issueInvite(secret, "bob", { reassign: true }));
  expect(given).toMatchObject({ status: 200 });
  expect(given.body.keeper).toBeUndefined();
});
