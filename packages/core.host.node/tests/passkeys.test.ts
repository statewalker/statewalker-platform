// Passkeys: one lets a new browser open the person's name, with a key of its own; nothing else it
// signed does (statewalker/statewalker-platform#1074).

import { createHash, generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { newCatalog } from "@statewalker/core.sdk";
import {
  type Passkey,
  passkeyChallenge,
  passkeyName,
  passkeySite,
} from "@statewalker/core.sdk/access/passkey";
import {
  deviceSubject,
  type ProofSubject,
  principalOf,
  proofOf,
} from "@statewalker/core.sdk/access/sign-in";
import { issueInvite, verifyToken } from "@statewalker/core.sdk/access/tokens";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterEach, beforeEach, expect, it } from "vitest";
import { localHost } from "../src/index.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [] };
const HOST = "app.example";
let host: ReturnType<typeof localHost>;
let laptop: PersonKey;
let fresh: PersonKey;

const post = async (path: string, body: object) => {
  const res = await host.fetch(
    new Request(`http://${HOST}${path}`, { method: "POST", body: JSON.stringify(body) }),
  );
  // biome-ignore lint/suspicious/noExplicitAny: a JSON reply
  return { status: res.status, body: (await res.json()) as any };
};
const challenge = async () => (await post("/auth/challenge", {})).body.challenge as string;
const proof = async (key: PersonKey, purpose: ProofSubject["purpose"], subject: string) => {
  const asked = { purpose, host: HOST, subject, challenge: await challenge() };
  return { person: key.id, challenge: asked.challenge, signature: await proofOf(key, asked) };
};
const enroll = async (key: PersonKey, name: string, options = {}) => {
  const invite = issueInvite(host.env.AUTH_SECRET_KEY as string, name, options);
  return post("/auth/enroll", { invite, ...(await proof(key, "enroll", invite)) });
};
const signIn = async (key: PersonKey, name = "ann") =>
  post("/auth/sign-in", { name, ...(await proof(key, "sign-in", name)) });
type Ask = Parameters<typeof deviceSubject>[0];
const ask = async (key: PersonKey, what: Ask, path: string, more: object = {}, subject = "") =>
  post(path, {
    name: "ann",
    ...more,
    ...(await proof(key, "device", deviceSubject(what, "ann", subject))),
  });

interface Authenticator {
  passkey: Passkey;
  key: KeyObject;
}
/** A passkey as an authenticator makes it. */
const authenticator = (algorithm: -7 | -8 | -257 = -7, id = "cred-1"): Authenticator => {
  const { publicKey, privateKey: key } =
    algorithm === -7
      ? generateKeyPairSync("ec", { namedCurve: "P-256" })
      : algorithm === -8
        ? generateKeyPairSync("ed25519")
        : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  return { key, passkey: { id, publicKey: spki, algorithm } };
};
/** What the authenticator signs, as the browser gives it; `said` and `flags` change it. */
const assertion = ({ key, passkey }: Authenticator, given: string, said = {}, more = {}) => {
  const { site = passkeySite(HOST), flags = 0x05 } = more as { site?: string; flags?: number };
  const client = { type: "webauthn.get", challenge: given, origin: `https://${HOST}`, ...said };
  const clientData = Buffer.from(JSON.stringify(client));
  const hash = (b: string | Buffer) => createHash("sha256").update(b).digest();
  const data = Buffer.concat([hash(site), Buffer.from([flags, 0, 0, 0, 0])]);
  const signature = sign(
    passkey.algorithm === -8 ? null : "sha256",
    Buffer.concat([data, hash(clientData)]),
    key,
  );
  const [c, a, s] = [clientData, data, signature].map((b) => b.toString("base64url"));
  return { clientData: c, authenticatorData: a, signature: s };
};
const add = async (made: Authenticator, by = laptop) =>
  ask(
    by,
    "add-passkey",
    "/auth/passkeys/add",
    { ...made.passkey, label: "Laptop" },
    await passkeyName(made.passkey),
  );
const open = async (
  made: Authenticator,
  {
    device = fresh.id,
    signedFor = device,
    name = "ann",
    at = HOST,
    said = {},
    more = {},
    given,
  }: {
    device?: string;
    signedFor?: string;
    name?: string;
    at?: string;
    said?: object;
    more?: object;
    given?: string;
  } = {},
) => {
  const once = given ?? (await challenge());
  const asked = await passkeyChallenge({ host: at, device: signedFor, challenge: once });
  return post("/auth/passkeys/open", {
    name,
    id: made.passkey.id,
    device,
    label: "New",
    challenge: once,
    ...assertion(made, asked, said, more),
  });
};
const ways = async (key: PersonKey) => (await ask(key, "list", "/auth/devices")).body;

beforeEach(async () => {
  host = localHost(newCatalog([app], []), { env: { AUTH_DEV: "0", AUTH_HOST: HOST } });
  laptop = await generatePersonKey();
  fresh = await generatePersonKey();
  await enroll(laptop, "ann");
});
afterEach(() => host.close());

it.each([-7, -8, -257] as const)("lets a new browser in, as the same person (%i)", async (alg) => {
  const made = authenticator(alg);
  const added = await add(made);
  expect(added.body.passkeys).toEqual([
    { id: "cred-1", label: "Laptop", added: expect.any(Number) },
  ]);
  expect((await signIn(fresh)).status).toBe(401);
  // an ECDSA signature's numbers are of any length: several are tried
  for (let i = 0; i < (alg === -7 ? 40 : 1); i++)
    expect(await open(made)).toEqual({ status: 200, body: { name: "ann" } });
  const signed = await signIn(fresh);
  expect(verifyToken(signed.body.token, host.env.AUTH_PUBLIC_KEY)).toMatchObject({
    user: "ann",
    teams: [principalOf(laptop.id)],
  });
  const now = await ways(fresh);
  expect(now.devices).toHaveLength(2);
  expect(now.passkeys[0].used).toEqual(expect.any(Number));
  // what the host tells of a passkey leaves its key out
  expect(JSON.stringify(now)).not.toContain(made.passkey.publicKey);
});

it("refuses a passkey that signed for anything else", async () => {
  const made = authenticator();
  await add(made);
  await enroll(await generatePersonKey(), "bob");
  const other = await generatePersonKey();
  const attempts: [string, Parameters<typeof open>[1]][] = [
    ["another browser's key", { signedFor: other.id }],
    ["another name", { name: "bob" }],
    ["a name nobody has", { name: "nobody" }],
    ["another host", { at: "evil.example" }],
    ["a page of a site under the host's name", { said: { origin: `https://evil.${HOST}` } }],
    ["a page of another port", { said: { origin: `https://${HOST}:8443` } }],
    ["a page without https", { said: { origin: `http://${HOST}` } }],
    ["a frame in another site's page", { said: { crossOrigin: true } }],
    ["making a passkey", { said: { type: "webauthn.create" } }],
    ["another site's passkey", { more: { site: "evil.example" } }],
    ["a person not checked", { more: { flags: 0x01 } }],
    ["nobody there", { more: { flags: 0x04 } }],
  ];
  for (const [what, how] of attempts) {
    const reply = await open(made, how);
    expect([what, reply.status]).toEqual([what, 401]);
  }
  // a passkey of the same id with another key
  expect((await open(authenticator())).status).toBe(401);
  expect((await open(made, { given: "junk" })).status).toBe(401);
  expect((await open(made, { device: "junk" })).status).toBe(400);
  expect((await signIn(fresh)).status).toBe(401);
  expect((await ways(laptop)).devices).toHaveLength(1);
});

it("takes a challenge once", async () => {
  const made = authenticator();
  await add(made);
  const given = await challenge();
  expect((await open(made, { given })).status).toBe(200);
  expect((await open(made, { given })).status).toBe(401);
});

it("only a device of the person adds or removes one, and for the very key it signed", async () => {
  const made = authenticator();
  expect((await add(made, fresh)).status).toBe(401);
  const other = authenticator();
  const swapped = await ask(
    laptop,
    "add-passkey",
    "/auth/passkeys/add",
    other.passkey,
    await passkeyName(made.passkey),
  );
  expect(swapped.status).toBe(401);
  const junk = { ...made, passkey: { ...made.passkey, publicKey: "junk" } };
  expect((await add(junk)).status).toBe(400);
  await add(made);
  const remove = (key: PersonKey) =>
    ask(key, "remove-passkey", "/auth/passkeys/remove", { passkey: "cred-1" }, "cred-1");
  expect((await remove(fresh)).status).toBe(401);
  expect((await remove(laptop)).body.passkeys).toEqual([]);
  expect((await open(made)).status).toBe(401);
});

it("the last device may leave while a passkey is left, and the name stays taken", async () => {
  const leave = (key: PersonKey) =>
    ask(key, "remove", "/auth/devices/remove", { device: key.id }, key.id);
  expect((await leave(laptop)).status).toBe(409);
  const made = authenticator();
  await add(made);
  expect((await leave(laptop)).body.devices).toEqual([]);
  expect((await signIn(laptop)).status).toBe(401);
  expect((await enroll(await generatePersonKey(), "ann")).status).toBe(409);
  expect((await open(made)).status).toBe(200);
  expect((await signIn(fresh)).status).toBe(200);
});

it("a recovery removes the passkeys", async () => {
  const made = authenticator();
  await add(made);
  const found = await generatePersonKey();
  await enroll(found, "ann", { recover: true });
  expect((await open(made)).status).toBe(401);
  expect((await ways(found)).passkeys).toEqual([]);
});

it("a recovery link opened on a device of the person leaves that one device", async () => {
  const made = authenticator();
  await add(made);
  await open(made);
  expect((await ways(laptop)).devices).toHaveLength(2);
  expect((await enroll(laptop, "ann", { recover: true })).status).toBe(200);
  expect(await ways(laptop)).toMatchObject({ devices: [{ key: laptop.id }], passkeys: [] });
  expect((await signIn(fresh)).status).toBe(401);
});

it("a first device that was removed is not the person under another name", async () => {
  const made = authenticator();
  await add(made);
  await open(made);
  await ask(fresh, "remove", "/auth/devices/remove", { device: laptop.id }, laptop.id);
  expect((await enroll(laptop, "bob")).status).toBe(422);
  // linked again, it is their device as before
  expect((await open(made, { device: laptop.id })).status).toBe(200);
  expect((await signIn(laptop)).status).toBe(200);
});

it("where too many devices open the name, the one not here for longest leaves", async () => {
  const made = authenticator();
  await add(made);
  const keys = [];
  for (let i = 0; i < 19; i++) {
    const key = await generatePersonKey();
    keys.push(key);
    await open(made, { device: key.id });
    await signIn(key);
  }
  await signIn(laptop);
  expect((await ways(laptop)).devices).toHaveLength(20);
  expect((await open(made)).status).toBe(200);
  expect((await ways(laptop)).devices).toHaveLength(20);
  expect((await signIn(fresh)).status).toBe(200);
  expect((await signIn(keys[0] as PersonKey)).status).toBe(401);
});
