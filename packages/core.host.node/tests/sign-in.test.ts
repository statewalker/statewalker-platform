// Signing in to a host with a person's key: an invite gives a name once, the key opens it from
// then on, and nothing else does (statewalker/statewalker-platform#242).

import { newCatalog } from "@statewalker/core.sdk";
import { type ProofSubject, principalOf, proofOf } from "@statewalker/core.sdk/access/sign-in";
import {
  asAgent,
  attenuate,
  issueInvite,
  issueToken,
  verifyToken,
} from "@statewalker/core.sdk/access/tokens";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterAll, expect, it } from "vitest";
import { localHost } from "../src/index.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [] };
const host = localHost(newCatalog([app], []), {
  env: { AUTH_DEV: "0", AUTH_HOST: "app.example" },
});
afterAll(() => host.close());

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
const invite = (name: string, options = {}) =>
  issueInvite(host.env.AUTH_SECRET_KEY as string, name, options);
const challenge = async () => (await post("/auth/challenge", {})).body.challenge as string;
const proof = async (key: PersonKey, purpose: ProofSubject["purpose"], subject: string) => {
  const asked = { purpose, host: "app.example", subject, challenge: await challenge() };
  return { person: key.id, challenge: asked.challenge, signature: await proofOf(key, asked) };
};
const enroll = async (key: PersonKey, given: string) =>
  post("/auth/enroll", { invite: given, ...(await proof(key, "enroll", given)) });
const signIn = async (key: PersonKey, name: string) =>
  post("/auth/sign-in", { name, ...(await proof(key, "sign-in", name)) });

it("says how to sign in, and signs nobody in by name", async () => {
  const about = await (
    await host.fetch(new Request("http://app.example/.well-known/host.json"))
  ).json();
  expect(about.auth).toEqual({ scheme: "bearer", signIn: "/auth/sign-in" });
  expect((await post("/auth/dev-login", { user: "alice" })).status).toBe(404);
});

it("an invite gives a name to a key, which then signs in without it", async () => {
  const key = await generatePersonKey();
  expect((await signIn(key, "ann")).status).toBe(401); // nobody has the name yet
  const joined = await enroll(key, invite("ann"));
  expect(joined).toMatchObject({ status: 200, body: { name: "ann" } });
  const signed = await signIn(key, "ann");
  expect(signed.status).toBe(200);
  expect(verifyToken(signed.body.token, host.env.AUTH_PUBLIC_KEY).user).toBe("ann");
  // the token is one of this platform: it creates the person's runtime
  const made = await post(
    "/runtimes/ann/home/api/create",
    { args: [{ id: "ann/home", owner: "ann", application: "test.app" }] },
    signed.body.token,
  );
  expect(made.status).toBe(200);
});

it("another key does not open the name, whether it is taken or not", async () => {
  await enroll(await generatePersonKey(), invite("bea"));
  const other = await generatePersonKey();
  const taken = await signIn(other, "bea");
  const free = await signIn(other, "nobody");
  expect([taken.status, free.status]).toEqual([401, 401]);
  expect(taken.body).toEqual(free.body);
});

it("a proof works once", async () => {
  const key = await generatePersonKey();
  await enroll(key, invite("cat"));
  const body = { name: "cat", ...(await proof(key, "sign-in", "cat")) };
  expect((await post("/auth/sign-in", body)).status).toBe(200);
  expect((await post("/auth/sign-in", body)).status).toBe(401);
});

it("an invite works for one person; the same person may ask again", async () => {
  const given = invite("dan");
  const key = await generatePersonKey();
  expect((await enroll(key, given)).status).toBe(200);
  expect((await enroll(key, given)).status).toBe(200);
  expect((await enroll(await generatePersonKey(), given)).status).toBe(409);
  // nor does a second invite take the name
  expect((await enroll(await generatePersonKey(), invite("dan"))).status).toBe(409);
  expect((await signIn(key, "dan")).status).toBe(200);
});

it("an invite that recovers replaces the lost key, once", async () => {
  const [lost, found] = [await generatePersonKey(), await generatePersonKey()];
  await enroll(lost, invite("eve"));
  const again = invite("eve", { recover: true });
  expect((await enroll(found, again)).status).toBe(200);
  expect((await signIn(found, "eve")).status).toBe(200);
  expect((await signIn(lost, "eve")).status).toBe(401);
  expect((await enroll(lost, again)).status).toBe(409);
});

it("a recovery link its own person used recovers nothing for whoever finds it", async () => {
  const key = await generatePersonKey();
  await enroll(key, invite("ivy"));
  const link = invite("ivy", { recover: true });
  expect((await enroll(key, link)).status).toBe(200);
  expect((await enroll(await generatePersonKey(), link)).status).toBe(409);
  expect((await signIn(key, "ivy")).status).toBe(200);
});

it("a proof made for another host opens nothing, whatever Host the request names", async () => {
  const key = await generatePersonKey();
  await enroll(key, invite("jan"));
  const made = { host: "evil.example", purpose: "sign-in", subject: "jan" } as const;
  const relay = async (to: typeof host, given: string) => {
    const signature = await proofOf(key, { ...made, challenge: given });
    const body = JSON.stringify({ name: "jan", person: key.id, challenge: given, signature });
    return to.fetch(new Request("http://evil.example/auth/sign-in", { method: "POST", body }));
  };
  expect((await relay(host, await challenge())).status).toBe(401);
  // a host that does not know its address signs people in on its own machine only
  const unnamed = localHost(newCatalog([app], []), { env: { AUTH_DEV: "0" } });
  try {
    const ask = (at: string) =>
      unnamed.fetch(new Request(`http://${at}/auth/challenge`, { method: "POST", body: "{}" }));
    expect((await ask("evil.example")).status).toBe(500);
    expect((await ask("127.0.0.1:8080")).status).toBe(200);
    const { challenge: given } = (await (await ask("localhost")).json()) as { challenge: string };
    expect((await relay(unnamed, given)).status).toBe(500);
  } finally {
    await unnamed.close();
  }
});

/** A runtime of `owner`'s, called as whoever's token. */
async function runtimeOf(owner: string) {
  const token = (await enroll(await generatePersonKey(), invite(owner))).body.token as string;
  const id = `${owner}/home`;
  const at = (method: string, args: unknown[], as = token) =>
    post(`/runtimes/${id}/api/${method}`, { args }, as);
  await at("create", [{ id, owner, application: "test.app" }]);
  const opens = async (as: string) => (await at("describe", [], as)).status;
  const write = async (as: string) => {
    const uri = `http://app.example/runtimes/${id}/content?uri=resource://notes/kept/a.md`;
    const headers = { authorization: `Bearer ${as}` };
    return (await host.fetch(new Request(uri, { method: "PUT", headers, body: "x" }))).status;
  };
  return { id, token, at, opens, write };
}
const join = async (name: string, options = {}) => {
  const key = await generatePersonKey();
  const { body } = await enroll(key, invite(name, options));
  return { key: principalOf(key.id), token: body.token as string };
};

it("sharing with a name gives access to that person's key", async () => {
  const { id, at, opens } = await runtimeOf("kim");
  const [lee, max] = [await join("lee"), await join("max")];
  expect(await opens(lee.token)).toBe(403);
  expect((await at("share", ["lee", "editor"])).body).toEqual({ value: { [lee.key]: "write" } });
  expect(await opens(lee.token)).toBe(200);
  expect(await opens(max.token)).toBe(403);
  // the runtime is among those they reach, and an agent of theirs is them, narrowed
  const about = await host.fetch(
    new Request("http://app.example/.well-known/host.json", {
      headers: { authorization: `Bearer ${lee.token}` },
    }),
  );
  const { runtimes, caller } = await about.json();
  expect(runtimes.reachable.map((r: { id: string }) => r.id)).toEqual([id]);
  expect(caller).toEqual({ user: "lee", teams: [lee.key] });
  expect(await opens(asAgent(lee.token, "helper"))).toBe(200);
  // nobody adds a key to a token they hold
  expect(await opens(attenuate(max.token, "team({key});", { key: lee.key }))).toBe(403);
  // a key works as well as the name, and the name takes back what its key has
  expect((await at("share", [max.key, "viewer"])).status).toBe(200);
  expect(await opens(max.token)).toBe(200);
  expect((await at("share", ["lee", null])).body).toEqual({ value: { [max.key]: "read" } });
  expect(await opens(lee.token)).toBe(403);
});

it("a name takes back what was given to its key", async () => {
  const { at, opens } = await runtimeOf("roy");
  const sue = await join("sue");
  await at("share", [sue.key, "editor"]);
  expect(await opens(sue.token)).toBe(200);
  expect((await at("share", ["sue", null])).body).toEqual({ value: {} });
  expect(await opens(sue.token)).toBe(403);
});

it("what a rule hides from a name stays hidden once it has another key", async () => {
  const { at, token, write } = await runtimeOf("tom");
  const secret = host.env.AUTH_SECRET_KEY as string;
  // an owner's agent, and a member through a team: neither is shared with again
  const uma = await join("uma");
  const inTeam = (person: string) => issueToken(secret, "uma", { teams: ["crew"], person });
  const person = uma.key.slice("key:".length);
  await at("describe", [], inTeam(person));
  expect((await at("share", ["crew", "editor"])).status).toBe(200);
  const hidden = { path: "resource://notes/kept", mode: "hidden" };
  const rules = [
    { ...hidden, user: "tom", agent: true },
    { ...hidden, user: "uma" },
  ];
  expect((await at("setRules", [rules])).status).toBe(200);
  expect(await write(asAgent(token, "helper"))).toBe(404);
  expect(await write(inTeam(person))).toBe(404);
  const owner = await join("tom", { reassign: true });
  await join("uma", { reassign: true });
  expect(await write(asAgent(owner.token, "helper"))).toBe(404);
  expect(await write(inTeam("another"))).toBe(404);
  expect(await write(owner.token)).not.toBe(404);
});

it("a name nobody has is refused, and a team of a caller's is not", async () => {
  const { at, opens } = await runtimeOf("ned");
  const refused = await at("share", ["nobody", "viewer"]);
  expect(refused).toMatchObject({
    status: 404,
    body: { error: { message: expect.stringContaining("nobody") } },
  });
  const rule = { path: "resource://notes/kept", mode: "hidden", user: "nobody" };
  expect((await at("setRules", [[rule]])).status).toBe(404);
  const secret = host.env.AUTH_SECRET_KEY as string;
  // a team, once somebody in it came here
  const member = issueToken(secret, "oda", { teams: ["staff"], person: "k" });
  expect((await at("share", ["staff", "viewer"])).status).toBe(404);
  expect(await opens(member)).toBe(403);
  expect((await at("share", ["staff", "viewer"])).status).toBe(200);
  expect(await opens(member)).toBe(200);
});

it("a reassigned name has its own runtimes, and nothing shared until it is given again", async () => {
  const { at, opens, write } = await runtimeOf("pam");
  const lost = await join("quin");
  await at("share", ["quin", "editor"]);
  const kept = { path: "resource://notes/kept", mode: "read", user: "quin" };
  expect((await at("setRules", [[kept]])).body).toEqual({ value: [{ ...kept, user: lost.key }] });
  expect(await write(lost.token)).toBe(403);

  const found = await join("quin", { reassign: true });
  expect(await opens(found.token)).toBe(403);
  // given again, the new key takes the place of the old one, under the same path rules
  expect((await at("share", ["quin", "editor"])).body).toEqual({ value: { [found.key]: "write" } });
  expect(await opens(found.token)).toBe(200);
  expect(await opens(lost.token)).toBe(403);
  expect(await write(found.token)).toBe(403);
  await at("setRules", [[]]);
  expect(await write(found.token)).not.toBe(403);

  const owner = await join("pam", { reassign: true });
  expect((await at("describe", [], owner.token)).status).toBe(200);
});

it("a recovered name keeps what was shared with it, under the same rules", async () => {
  const { at, opens, write } = await runtimeOf("rea");
  const lost = await join("sam");
  await at("share", ["sam", "editor"]);
  const kept = { path: "resource://notes/kept", mode: "read", user: "sam" };
  await at("setRules", [[kept]]);
  const found = await join("sam", { recover: true });
  expect(await opens(found.token)).toBe(200);
  expect(await write(found.token)).toBe(403);
  // the name still stands for the same person: what is given and taken by it reaches them
  expect((await at("share", ["sam", "viewer"])).body).toEqual({ value: { [lost.key]: "read" } });
  expect((await at("share", ["sam", null])).body).toEqual({ value: {} });
  expect(await opens(found.token)).toBe(403);
  // given away after that, it stands for somebody else
  const other = await join("sam", { reassign: true });
  expect(other.key).not.toBe(lost.key);
  expect((await at("share", ["sam", "viewer"])).body).toEqual({ value: { [other.key]: "read" } });
  expect(await opens(found.token)).toBe(403);
});

it("a key is the person of one name only, also once it is lost", async () => {
  const { at, opens } = await runtimeOf("vic");
  const lost = await generatePersonKey();
  await enroll(lost, invite("wes"));
  await at("share", ["wes", "editor"]);
  // with another name, whoever has the lost key would be wes in every access list
  const given = invite("xia");
  expect((await enroll(lost, given)).status).toBe(422);
  const found = await join("wes", { recover: true });
  expect(await opens(found.token)).toBe(200);
  expect((await signIn(lost, "wes")).status).toBe(401);
  expect((await enroll(lost, given)).status).toBe(422);
  // the invite waits for a new key, which is somebody else
  const xia = await enroll(await generatePersonKey(), given);
  expect(xia.status).toBe(200);
  expect(await opens(xia.body.token)).toBe(403);
});

it("the key of a name given to somebody else stays the person's before", async () => {
  const { at } = await runtimeOf("giver");
  const first = await generatePersonKey();
  expect((await enroll(first, invite("given-away"))).status).toBe(200);
  await at("share", ["given-away", "editor"]);
  const next = await join("given-away", { reassign: true });
  expect((await enroll(first, invite("another"))).status).toBe(422);
  expect((await enroll(first, invite("given-away", { reassign: true }))).status).toBe(422);
  expect((await at("share", ["given-away", "viewer"])).body.value).toHaveProperty(next.key);
});

it("names that shared a key before: the first to sign in keeps it, the other starts anew", async () => {
  const { at, opens } = await runtimeOf("sharer");
  const key = await generatePersonKey();
  expect((await enroll(key, invite("double"))).status).toBe(200);
  await at("share", ["double", "editor"]);
  // as an earlier version left it: a second name with the same key
  const profile = host.env.PROFILE.getByName("double-too");
  await profile.call("enroll", [key.id, { id: "x", expires: Date.now() + 60_000, recover: false }]);
  expect((await signIn(key, "double")).status).toBe(200);
  expect((await signIn(key, "double-too")).status).toBe(401);
  const too = await join("double-too", { recover: true });
  expect(await opens(too.token)).toBe(403);
  expect((await signIn(key, "double")).status).toBe(200);
});

it("an invite refused leaves the key free", async () => {
  const key = await generatePersonKey();
  await enroll(await generatePersonKey(), invite("held"));
  expect((await enroll(key, invite("held"))).status).toBe(409);
  expect((await enroll(key, invite("free"))).status).toBe(200);
});

it("a name given to somebody else through a device that opened it is a new person's", async () => {
  const { at, opens } = await runtimeOf("yan");
  const first = await generatePersonKey();
  await enroll(first, invite("zoe"));
  await at("share", ["zoe", "editor"]);
  const given = invite("zoe", { reassign: true });
  // the key that is the person cannot become another one
  expect((await enroll(first, given)).status).toBe(422);
  const second = await generatePersonKey();
  await enroll(second, invite("zoe", { recover: true }));
  const reassigned = await enroll(second, given);
  expect(reassigned.status).toBe(200);
  expect(await opens(reassigned.body.token)).toBe(403);
  expect((await enroll(second, given)).status).toBe(200); // asked again
});

it("a person creates runtimes under their own name only", async () => {
  const { body } = await enroll(await generatePersonKey(), invite("fay"));
  const at = (id: string, owner: string) =>
    post(
      `/runtimes/${id}/api/create`,
      { args: [{ id, owner, application: "test.app" }] },
      body.token,
    );
  expect((await at("gus/home", "fay")).status).toBe(403);
  expect((await at("gus/home", "gus")).status).toBe(403);
  expect((await at("fay/home", "fay")).status).toBe(200);
});

it("refuses a request that misses a part, and a sign-in without a name", async () => {
  expect((await post("/auth/sign-in", { name: "ann" })).status).toBe(400);
  const key = await generatePersonKey();
  expect((await post("/auth/sign-in", await proof(key, "sign-in", "ann"))).status).toBe(400);
  expect((await enroll(key, "junk")).status).toBe(401);
});
