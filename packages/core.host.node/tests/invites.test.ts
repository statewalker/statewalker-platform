// A workspace's invitations: the host signs the link and gives it to the owner's page only, the
// runtime records what became of it, and whoever takes it gets the role it was made for.

import { newCatalog } from "@statewalker/core.sdk";
import { type ProofSubject, proofOf } from "@statewalker/core.sdk/access/sign-in";
import { asAgent, forRuntime, issueInvite, issueToken } from "@statewalker/core.sdk/access/tokens";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterEach, expect, it, vi } from "vitest";
import { localHost } from "../src/index.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [] };
const RT = "ann/home";
let host: ReturnType<typeof localHost>;
afterEach(async () => {
  vi.useRealTimers();
  await host.close();
});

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
const enroll = async (key: PersonKey, invite: string) => {
  const { challenge } = (await post("/auth/challenge", {})).body;
  const asked: ProofSubject = {
    purpose: "enroll",
    host: "app.example",
    subject: invite,
    challenge,
  };
  const signature = await proofOf(key, asked);
  return post("/auth/enroll", { invite, person: key.id, challenge, signature });
};
const share = (token: string, who: string, role: string | null) =>
  post(`/runtimes/${RT}/api/share`, { args: [who, role] }, token);
const describes = async (token: string) =>
  (await post(`/runtimes/${RT}/api/describe`, { args: [] }, token)).status;

/** A host where ann owns a runtime. */
async function setUp(env: Record<string, string> = { AUTH_INVITES: "1" }) {
  host = localHost(newCatalog([app], []), {
    env: { AUTH_DEV: "0", AUTH_HOST: "app.example", ...env },
  });
  const secret = host.env.AUTH_SECRET_KEY as string;
  const joined = await enroll(await generatePersonKey(), issueInvite(secret, "ann"));
  const ann = joined.body.token as string;
  await post(
    `/runtimes/${RT}/api/create`,
    { args: [{ id: RT, owner: "ann", application: app.id }] },
    ann,
  );
  const invite = (name: string, more: object = {}, token = ann) =>
    post("/auth/invite", { runtime: RT, name, role: "viewer", ...more }, token);
  const list = async (token = ann) =>
    (await post(`/runtimes/${RT}/api/invites`, { args: [] }, token)).body.value;
  return { ann, secret, invite, list };
}

it("is offered only where the host's keeper allows it", async () => {
  const about = async () =>
    (await (await host.fetch(new Request("http://app.example/.well-known/host.json"))).json()).auth;
  const { invite } = await setUp({});
  expect((await about()).invite).toBeUndefined();
  expect((await invite("bob")).status).toBe(403);
  await host.close();
  await setUp();
  expect((await about()).invite).toBe("/auth/invite");
});

it("gives the role it was made for to whoever takes it, and records it", async () => {
  const { ann, invite, list } = await setUp();
  const made = await invite("bob", { role: "editor", days: 2 });
  expect(made.status).toBe(200);
  expect(await list()).toMatchObject([
    { name: "bob", level: "write", state: "waiting", by: "ann", events: [{ kind: "created" }] },
  ]);
  // the runtime, whose code anybody may have written, never holds what opens the name
  expect(JSON.stringify(await host.api("runtime", RT, "dump"))).not.toContain(made.body.invite);
  expect((await post("/auth/invited", { invite: made.body.invite })).body).toMatchObject({
    name: "bob",
    runtime: RT,
    by: "ann",
    level: "write",
    state: "waiting",
  });
  const bob = await generatePersonKey();
  const joined = await enroll(bob, made.body.invite);
  expect(joined).toMatchObject({ status: 200, body: { name: "bob", runtime: RT } });
  expect(await describes(joined.body.token)).toBe(200);
  expect(await list()).toMatchObject([
    { state: "accepted", events: [{ kind: "created" }, { kind: "accepted" }] },
  ]);
  // once: for another key it is used; for the same one it changes nothing, also after a removal
  expect((await enroll(await generatePersonKey(), made.body.invite)).status).toBe(409);
  await share(ann, "bob", null);
  expect((await enroll(bob, made.body.invite)).status).toBe(200);
  expect(await describes(joined.body.token)).toBe(403);
});

it("leaves no second link to come back with, once one is taken or the person is removed", async () => {
  const { ann, invite, list } = await setUp();
  const [owner, viewer] = [await invite("bob", { role: "owner" }), await invite("bob")];
  const other = await invite("cleo");
  const bob = await generatePersonKey();
  const { token } = (await enroll(bob, viewer.body.invite)).body;
  const states = async () =>
    Object.fromEntries((await list()).map((i: { id: string; state: string }) => [i.id, i.state]));
  expect(await states()).toEqual({
    [owner.body.id]: "cancelled",
    [viewer.body.id]: "accepted",
    [other.body.id]: "waiting",
  });
  await share(ann, "bob", null);
  expect((await enroll(bob, owner.body.invite)).status).toBe(410);
  expect(await describes(token)).toBe(403);
  // removed before they answered: the link ends with the access
  await share(ann, "cleo", null);
  expect((await enroll(await generatePersonKey(), other.body.invite)).status).toBe(410);
});

it("only an owner's own page makes one", async () => {
  const { ann, secret, invite } = await setUp();
  const first = await invite("bob");
  const bob = (await enroll(await generatePersonKey(), first.body.invite)).body.token;
  expect((await invite("cleo", {}, bob)).status).toBe(403); // a viewer
  expect((await invite("cleo", {}, issueToken(secret, "zoe"))).status).toBe(403); // a stranger
  expect((await invite("cleo", {}, asAgent(ann, "helper"))).status).toBe(403);
  // what a runtime's code sees of its callers is a token for that runtime: it brings nobody in
  expect((await invite("cleo", {}, await forRuntime(ann, RT))).status).toBe(403);
  expect((await post("/auth/invite", { runtime: RT, name: "cleo", role: "viewer" })).status).toBe(
    401,
  );
});

it("refuses a name that is taken or is none, a role that is none, and an endless link", async () => {
  const { invite, list } = await setUp();
  expect((await invite("ann")).status).toBe(409);
  expect((await invite("Bob Smith")).status).toBe(400);
  expect((await invite("bob", { role: "king" })).status).toBe(400);
  expect((await invite("bob", { days: 365 })).status).toBe(400);
  expect(await list()).toEqual([]);
});

it("cancelled or declined, it opens nothing, and its name stays free", async () => {
  const { ann, invite, list } = await setUp();
  const [one, two] = [await invite("bob"), await invite("bob")];
  const [waiting] = await list();
  expect(
    (await post(`/runtimes/${RT}/api/cancelInvite`, { args: [one.body.id] }, ann)).status,
  ).toBe(200);
  expect(waiting.state).toBe("waiting");
  expect((await post("/auth/decline", { invite: two.body.invite })).status).toBe(200);
  const key = await generatePersonKey();
  for (const { body } of [one, two]) expect((await enroll(key, body.invite)).status).toBe(410);
  expect((await list()).map((i: { state: string }) => i.state).sort()).toEqual([
    "cancelled",
    "declined",
  ]);
  // an answer is final: a declined one is not cancelled after, nor an accepted one declined
  await post(`/runtimes/${RT}/api/cancelInvite`, { args: [two.body.id] }, ann);
  expect((await list()).some((i: { state: string }) => i.state === "declined")).toBe(true);
  const three = await invite("bob");
  expect((await enroll(key, three.body.invite)).status).toBe(200);
  await post("/auth/decline", { invite: three.body.invite });
  expect((await list()).some((i: { state: string }) => i.state === "accepted")).toBe(true);
});

it("ends with its days, and with its maker's right to share", async () => {
  const { ann, invite, list } = await setUp();
  const first = await invite("bob", { role: "owner" });
  const bob = (await enroll(await generatePersonKey(), first.body.invite)).body.token;
  const his = await invite("cleo", {}, bob);
  expect(his.status).toBe(200);
  await share(ann, "bob", "viewer");
  expect((await enroll(await generatePersonKey(), his.body.invite)).status).toBe(410);
  expect((await list()).find((i: { name: string }) => i.name === "cleo").state).toBe("cancelled");
  const late = await invite("dan", { days: 1 });
  vi.useFakeTimers({ now: Date.now() + 2 * 86_400_000, toFake: ["Date"] });
  expect((await post("/auth/invited", { invite: late.body.invite })).status).toBe(401);
  const token = issueToken(host.env.AUTH_SECRET_KEY as string, "ann");
  expect((await list(token)).find((i: { name: string }) => i.name === "dan")).toMatchObject({
    state: "expired",
    events: [{ kind: "created" }, { kind: "expired" }],
  });
});
