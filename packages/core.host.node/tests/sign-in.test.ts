// Signing in to a host with a person's key: an invite gives a name once, the key opens it from
// then on, and nothing else does (statewalker/statewalker-platform#242).

import { newCatalog } from "@statewalker/core.sdk";
import { type ProofSubject, proofOf } from "@statewalker/core.sdk/access/sign-in";
import { issueInvite, verifyToken } from "@statewalker/core.sdk/access/tokens";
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
