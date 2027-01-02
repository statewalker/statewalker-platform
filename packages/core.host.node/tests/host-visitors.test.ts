// A host that lets people in without an invite (`AUTH_OPEN`, statewalker/statewalker-root#1359): a
// visitor's key gets a name that the host makes, and nothing of theirs runs code on the host or
// reads its disk until a keeper trusts them.

import { createHash } from "node:crypto";
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
  type WorkerLoader,
} from "@statewalker/core.sdk";
import {
  deviceSubject,
  ENTER,
  type KeeperAsk,
  type ProofSubject,
  proofOf,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { s } from "@statewalker/core.sdk/schema";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localHost } from "../src/index.js";

const DISK = { backend: "node", root: import.meta.dirname };
const Ask = (id: string) =>
  commandToken(`${id}/ask`, {
    title: "Ask",
    input: s.json<{ what: string }>({ type: "object" }),
    output: s.json<string>({}),
  });
const server = defineServer({
  load: async (ctx) =>
    (
      await ctx.loader
        ?.get("x", () => ({ mainModule: "a.js", modules: {} }))
        .getEntrypoint()
        .fetch("http://x/")
    )?.text() ?? "none",
  disk: async (ctx) => {
    const files = await ctx.files(DISK);
    return String(await files.exists("/host-visitors.test.ts"));
  },
  standing: async (ctx) => String(await ctx.standing?.()),
});
const Server = (id: string) => adapterToken<Remote<typeof server>>(`${id}/server`);
const fragment = (id: string, loader: true | "own") =>
  defineFragment({
    id,
    bindings: { loader },
    server,
    contributes: [
      adapter<Remote<typeof server>, typeof server>(Server(id), (f) => f.server),
      command(Ask(id), async (ctx, { what }) => {
        if (what !== "mount") return ctx.get(Server(id))[what as "load" | "disk" | "standing"]();
        await ctx.runtime?.addMount({ name: "disk", files: DISK });
        return "mounted";
      }),
    ],
  });
const theirs = fragment("org.example.theirs", true);
const own = fragment("org.example.own", "own");
const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [theirs.id, own.id] };
const loader: WorkerLoader = {
  get: () => ({ getEntrypoint: () => ({ fetch: async () => new Response("ran") }) }),
};

const KEEPERS = /Only a keeper of this server opens its folders/;

let host: ReturnType<typeof localHost>;
const open = (env: Record<string, string> = {}) => {
  host = localHost(newCatalog([app], [theirs, own]), {
    env: { AUTH_DEV: "0", AUTH_HOST: "app.example", AUTH_OPEN: "1", ...env },
    bindings: { loader },
  });
};
beforeEach(() => open());
afterEach(() => {
  vi.unstubAllEnvs();
  host.close();
});

const post = async (path: string, body: object, token?: string, from = "203.0.113.7") => {
  const res = await host.fetch(
    new Request(`http://app.example${path}`, {
      method: "POST",
      headers: { "x-forwarded-for": from, ...(token ? { authorization: `Bearer ${token}` } : {}) },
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
  from?: string,
) => {
  const { challenge } = (await post("/auth/challenge", {})).body;
  const signature = await proofOf(key, { purpose, host: "app.example", subject, challenge });
  return post(path, { ...body, person: key.id, challenge, signature }, undefined, from);
};
const enter = (key: PersonKey, from?: string) =>
  prove("/auth/enter", key, "enroll", ENTER, {}, from);
const setUp = (name: string, key: PersonKey) =>
  prove("/auth/setup", key, "enroll", setupSubject(name), { name });
const signIn = (name: string, key: PersonKey) =>
  prove("/auth/sign-in", key, "sign-in", name, { name });
const asks = (name: string, key: PersonKey, ask: KeeperAsk, about = "") =>
  prove("/auth/people", key, "device", deviceSubject(ask, name, about), { name, ask, about });
const auth = async () =>
  (await (await host.fetch(new Request("http://app.example/.well-known/host.json"))).json()).auth;
const key = generatePersonKey;

const create = (token: string, id: string, owner = id.split("/")[0]) =>
  post(`/runtimes/${id}/api/create`, { args: [{ id, owner, application: app.id }] }, token);
const ask = async (token: string, id: string, fragmentId: string, what: string) =>
  (await post(`/runtimes/${id}/api/run`, { args: [Ask(fragmentId).id, { what }] }, token)).body;

it("gives a visitor's key a name of its own, the same when asked again", async () => {
  expect((await auth()).enter).toBe("/auth/enter");
  const mine = await key();
  const first = await enter(mine);
  expect(first).toMatchObject({ status: 200, body: { visitor: true } });
  expect(first.body.name).toMatch(/^[a-z]+-[a-z]+-\d{4}$/);
  expect((await enter(mine)).body.name).toBe(first.body.name);
  expect((await enter(await key())).body.name).not.toBe(first.body.name);
  expect((await signIn(first.body.name, mine)).body).toMatchObject({ visitor: true });
  expect((await signIn(first.body.name, await key())).status).toBe(401);
  expect((await create(first.body.token, `${first.body.name}/one`)).status).toBe(200);
});

it("lets nobody enter where its settings do not say so", async () => {
  host.close();
  open({ AUTH_OPEN: "" });
  expect((await auth()).enter).toBeUndefined();
  expect((await enter(await key())).status).toBe(403);
});

it("waits for its keeper before it opens", async () => {
  host.close();
  open({ AUTH_SETUP: "1" });
  expect(await auth()).toMatchObject({ setup: "/auth/setup" });
  expect((await auth()).enter).toBeUndefined();
  expect((await enter(await key())).status).toBe(403);
  expect((await setUp("ann", await key())).status).toBe(200);
  expect((await enter(await key())).status).toBe(200);
});

it("lets ten new visitors an hour in from one network, and those it knows always", async () => {
  const mine = await key();
  await enter(mine, "2001:db8:1:2::1");
  for (let i = 2; i <= 10; i++)
    expect((await enter(await key(), `2001:db8:1:2::${i}`)).status).toBe(200);
  const late = await key();
  expect((await enter(late, "2001:db8:1:2:ffff::1")).status).toBe(429);
  expect(await host.api("profile", `key:${late.id}`, "dump")).toEqual({});
  expect((await enter(mine, "2001:db8:1:2::1")).status).toBe(200);
  // what the visitor writes in front of the address their proxy saw counts for nothing
  expect((await enter(await key(), "198.51.100.1, 2001:db8:1:2::9")).status).toBe(429);
  expect((await enter(await key(), "198.51.100.1")).status).toBe(200);
});

it("runs no code of a visitor's, and reads no folder of the machine, until they are trusted", async () => {
  host.close();
  open({ AUTH_SETUP: "1", AUTH_INVITES: "1", AUTH_ARRIVALS: "1" });
  const ann = await key();
  await setUp("ann", ann);
  const mine = await key();
  const { name, token } = (await enter(mine)).body;
  const id = `${name}/one`;
  await create(token, id);
  const trusted = /keeper of this server trusts/;
  expect((await ask(token, id, theirs.id, "load")).error.message).toMatch(trusted);
  expect((await ask(token, id, theirs.id, "disk")).error.message).toMatch(KEEPERS);
  // the fragment's own code, which it ships, does its work
  expect((await ask(token, id, own.id, "load")).value).toBe("ran");
  // they make nobody else a person the host trusts, nor bring an application with its data
  const invite = { runtime: id, name: "zoe", role: "owner" };
  expect((await post("/auth/invite", invite, token)).status).toBe(403);

  const { people } = (await asks("ann", ann, "people")).body;
  expect(people.find((p: { name: string }) => p.name === name)).toMatchObject({ visitor: true });
  expect((await asks(name, mine, "trust", name)).status).toBe(403);
  const after = (await asks("ann", ann, "trust", name)).body.people;
  expect(after.find((p: { name: string }) => p.name === name).visitor).toBeUndefined();
  expect((await ask(token, id, theirs.id, "load")).value).toBe("ran");
  expect((await ask(token, id, theirs.id, "disk")).error.message).toMatch(KEEPERS);
  expect((await signIn(name, mine)).body.visitor).toBeUndefined();
  // trust lets nobody in again who is blocked, and takes no role
  await asks("ann", ann, "block", name);
  await asks("ann", ann, "trust", name);
  expect((await signIn(name, mine)).status).toBe(403);
  expect((await enter(mine)).status).toBe(403);
  await asks("ann", ann, "trust", "ann");
  expect((await signIn("ann", ann)).body.keeper).toBe(true);
});

it("runs no code for a visitor in somebody else's application either", async () => {
  host.close();
  open({ AUTH_SETUP: "1" });
  const ann = await key();
  const { token } = (await setUp("ann", ann)).body;
  await create(token, "ann/one");
  expect((await ask(token, "ann/one", theirs.id, "load")).value).toBe("ran");
  const guest = (await enter(await key())).body;
  const shared = { args: [guest.name, "editor"] };
  expect((await post("/runtimes/ann/one/api/share", shared, token)).status).toBe(200);
  expect((await ask(guest.token, "ann/one", theirs.id, "load")).error.code).toBe("internal");
  expect((await ask(guest.token, "ann/one", theirs.id, "disk")).error.message).toMatch(KEEPERS);
});

it("makes a visitor no owner of somebody else's application, by name or by key", async () => {
  host.close();
  open({ AUTH_SETUP: "1" });
  const ann = await key();
  const { token } = (await setUp("ann", ann)).body;
  await create(token, "ann/one");
  const mine = await key();
  const { name } = (await enter(mine)).body;
  const share = (who: string, role: string) =>
    post("/runtimes/ann/one/api/share", { args: [who, role] }, token);
  const refused = await share(name, "owner");
  expect(refused.status).toBe(403);
  expect(refused.body.error.message).toMatch(/can be an editor or a viewer/);
  // a key that has not entered yet may do so later
  const late = `key:${(await key()).id}`;
  expect((await share(late, "editor")).status).toBe(200);
  expect((await share(late, "owner")).status).toBe(403);
  expect((await share(name, "editor")).status).toBe(200);
  // the same person, by the key that the list has for them
  expect((await share(`key:${mine.id}`, "owner")).status).toBe(403);
  await asks("ann", ann, "trust", name);
  expect((await share(name, "owner")).status).toBe(200);
});

it("keeps applications on loan in a visitor's count, and lends none", async () => {
  const { name, token } = (await enter(await key())).body;
  await create(token, `${name}/a`);
  const asked = [token, `${name}/a`, name];
  expect(await host.api("runtime", `${name}/~arrivals`, "mover", ...asked)).toMatchObject({
    status: 403,
  });
  await host.api("profile", name, "lendRuntime", `${name}/a`);
  await create(token, `${name}/b`);
  await create(token, `${name}/c`);
  expect((await create(token, `${name}/d`)).status).toBe(403);
});

it("runs no uploaded code in the place of a fragment of the host's own", async () => {
  host.close();
  open({ AUTH_SETUP: "1" });
  const ann = await key();
  await setUp("ann", ann);
  const mine = await key();
  const { name, token } = (await enter(mine)).body;
  const id = `${name}/one`;
  await create(token, id);
  const api = (method: string, ...args: unknown[]) =>
    post(`/runtimes/${id}/api/${method}`, { args }, token);
  const code = `export default { id: "${own.id}" };`;
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 16);
  const half = { file: `runtime.${hash}.js`, hash, imports: [] };
  const halves = { runtime: half, server: half };
  const archive = {
    manifest: { id: own.id, version: "9.0.0", package: "@example/own", halves },
    files: { [half.file]: code },
  };
  expect((await api("uploadArchive", archive)).status).toBe(403);
  // one that is in the store all the same (the store is the owner's, not the application's)
  await host.api("store", "host", "put", name, archive);
  expect((await api("remove", own.id)).status).toBe(200);
  const refused = await api("install", own.id);
  expect(refused.status).toBe(403);
  expect(refused.body.error.message).toMatch(/keeper of this server trusts/);
  expect((await api("install", [own.id])).status).toBe(403);
  await asks("ann", ann, "trust", name);
  expect((await api("install", own.id)).status).toBe(200);
});

it("runs no code of a project where the operator turned it off, whoever asks", async () => {
  vi.stubEnv("STATEWALKER_SCRIPTS", "off");
  host.close();
  open({ AUTH_SETUP: "1" });
  const { token } = (await setUp("ann", await key())).body;
  await create(token, "ann/one");
  const off = (await ask(token, "ann/one", theirs.id, "load")).error.message;
  expect(off).toMatch(/STATEWALKER_SCRIPTS=on/);
  expect((await ask(token, "ann/one", own.id, "load")).value).toBe("ran");
});

it("opens folders of the machine in a keeper's applications only, those mounted before too", async () => {
  host.close();
  open({ AUTH_SETUP: "1" });
  const ann = await key();
  const keeper = (await setUp("ann", ann)).body.token;
  await create(keeper, "ann/one");
  expect((await ask(keeper, "ann/one", theirs.id, "mount")).value).toBe("mounted");
  expect((await ask(keeper, "ann/one", theirs.id, "disk")).value).toBe("true");

  const mine = await key();
  const { name, token } = (await enter(mine)).body;
  await asks("ann", ann, "trust", name);
  const id = `${name}/one`;
  // as an application had it from before
  const options = { id, owner: name, application: app.id, mounts: [{ name: "old", files: DISK }] };
  expect((await post(`/runtimes/${id}/api/create`, { args: [options] }, token)).status).toBe(200);
  expect((await ask(token, id, theirs.id, "mount")).error.message).toMatch(KEEPERS);
  expect((await ask(token, id, theirs.id, "disk")).error.message).toMatch(KEEPERS);
  // who is trusted reads what a keeper mounted and shared, and mounts nothing there
  const shared = { args: [name, "editor"] };
  await post("/runtimes/ann/one/api/share", shared, keeper);
  expect((await ask(token, "ann/one", theirs.id, "disk")).value).toBe("true");
  expect((await ask(token, "ann/one", theirs.id, "mount")).error.message).toMatch(KEEPERS);

  await asks("ann", ann, "make-keeper", name);
  expect((await ask(token, id, theirs.id, "disk")).value).toBe("true");
});

it("keeps three applications for a visitor, all under their own name", async () => {
  const mine = await key();
  const { name, token } = (await enter(mine)).body;
  for (const one of ["a", "b", "c"])
    expect((await create(token, `${name}/${one}`)).status).toBe(200);
  const more = await create(token, `${name}/d`);
  expect(more.status).toBe(403);
  expect(more.body.error.message).toMatch(/at most 3/);
  // their key is a name as good as theirs to an access list: not to own anything
  const byKey = `key:${mine.id}`;
  expect((await create(token, `${byKey}/a`, byKey)).status).toBe(403);
  expect((await create(token, `${name}/e`, byKey)).status).toBe(403);
});

it("says what who asks is to the host: a keeper in a keeper's application alone", async () => {
  // where nobody keeps the host, whose application it is does, but for a visitor
  const first = (await enter(await key())).body;
  await create(first.token, `${first.name}/one`);
  expect((await ask(first.token, `${first.name}/one`, own.id, "standing")).value).toBe("visitor");
  const options = { id: "zoe/one", owner: "zoe", application: app.id };
  await host.api("runtime", "zoe/one", "create", options);
  expect(await host.api("runtime", "zoe/one", "standing")).toBe("keeper");
  expect(await host.api("runtime", "zoe/one", "standing", "max")).toBe("person");

  host.close();
  open({ AUTH_SETUP: "1" });
  const ann = await key();
  const keeper = (await setUp("ann", ann)).body.token;
  await create(keeper, "ann/one");
  const { name, token } = (await enter(await key())).body;
  const id = `${name}/one`;
  await create(token, id);
  const standing = async (who: string, where: string) =>
    (await ask(who, where, own.id, "standing")).value;
  expect(await standing(keeper, "ann/one")).toBe("keeper");
  expect(await standing(token, id)).toBe("visitor");
  await post("/runtimes/ann/one/api/share", { args: [name, "editor"] }, keeper);
  await post(`/runtimes/${id}/api/share`, { args: ["ann", "editor"] }, token);
  expect(await standing(token, "ann/one")).toBe("visitor");
  expect(await standing(keeper, id)).toBe("visitor");
  await asks("ann", ann, "trust", name);
  expect(await standing(token, "ann/one")).toBe("person");
  expect(await standing(token, id)).toBe("person");
  expect(await standing(keeper, id)).toBe("person");
});
