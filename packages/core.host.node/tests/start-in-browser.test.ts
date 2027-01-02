// Somebody who started in their browser, without a server (statewalker/statewalker-root#1376): the
// name made from their key is theirs on every host, so what they made moves there, as a visitor's or
// under the name they sign in with, within what the host lets them keep.

import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { departures, memoryLog } from "@statewalker/core.host/moving";
import { ownNameOf } from "@statewalker/core.host/page";
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
} from "@statewalker/core.sdk";
import {
  deviceSubject,
  ENTER,
  type ProofSubject,
  proofOf,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { s } from "@statewalker/core.sdk/schema";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { readFile } from "@statewalker/webrun-files";
import { afterEach, beforeEach, expect, it } from "vitest";
import { localHost } from "../src/index.js";

const ID = "org.example.store";
const SPEC = { backend: "sqlite", root: "files" };
const MB = 1024 * 1024;
const server = defineServer({
  write: async (ctx, path: string, size: number) =>
    (await ctx.files(SPEC)).write(path, [randomBytes(size)]),
  size: async (ctx, path: string) => (await readFile(await ctx.files(SPEC), path)).length,
});
const Server = adapterToken<Remote<typeof server>>(`${ID}/server`);
const Do = commandToken(`${ID}/do`, {
  title: "Do",
  input: s.json<{ what: "write" | "size"; args: unknown[] }>({ type: "object" }),
  output: s.json<unknown>({}),
});
const store = defineFragment({
  id: ID,
  server,
  contributes: [
    adapter<Remote<typeof server>, typeof server>(Server, (f) => f.server),
    command(Do, async (ctx, { what, args }) => {
      const its = ctx.get(Server) as unknown as Record<string, (...a: unknown[]) => unknown>;
      return (await its[what]?.(...args)) ?? null;
    }),
  ],
});
const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [ID] };
const ADDRESS = "app.example";

type Host = ReturnType<typeof localHost>;
let tab: Host;
let there: Host;
let ann: PersonKey;
const open = (env: Record<string, string>) =>
  localHost(newCatalog([app], [store]), {
    env,
    data: mkdtempSync(join(tmpdir(), "sw-start-")),
  });
beforeEach(async () => {
  tab = open({});
  there = open({ AUTH_DEV: "0", AUTH_HOST: ADDRESS, AUTH_SETUP: "1", AUTH_OPEN: "1" });
  ann = await generatePersonKey();
  await prove("/auth/setup", ann, "enroll", setupSubject("ann"), { name: "ann" });
});
afterEach(async () => {
  await Promise.all([tab.close(), there.close()]);
});

const ask = async (method: string, path: string, body?: object, token?: string) => {
  const res = await there.fetch(
    new Request(`http://${ADDRESS}${path}`, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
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
  body: object = {},
) => {
  const { challenge } = (await ask("POST", "/auth/challenge", {})).body;
  const signature = await proofOf(key, { purpose, host: ADDRESS, subject, challenge });
  return ask("POST", path, { ...body, person: key.id, challenge, signature });
};
const enter = async (key: PersonKey) => (await prove("/auth/enter", key, "enroll", ENTER)).body;
const limits = (visitor: object) => {
  const about = JSON.stringify({ visitor, person: {} });
  const asked = { name: "ann", ask: "limits", about };
  return prove("/auth/people", ann, "device", deviceSubject("limits", "ann", about), asked);
};
const run = async (id: string, token: string, what: string, ...args: unknown[]) =>
  (await ask("POST", `/runtimes/${id}/api/run`, { args: [Do.id, { what, args }] }, token)).body;

/** An application of the tab's. */
const make = async (id: string, size = 1000) => {
  const owner = id.split("/")[0] ?? "";
  await tab.api("runtime", id, "create", { id, owner, application: app.id });
  await tab.api("runtime", id, "run", Do.id, { what: "write", args: ["/a.bin", size] });
};
const move = async (id: string, theirToken: string) => {
  const ends = departures(await tab.moving(), memoryLog(), (request) => there.fetch(request));
  const token = await tab.login(id.split("/")[0] ?? "");
  return ends.move({ runtime: id, to: `http://${ADDRESS}`, token, theirToken });
};

it("a browser's key gives the same name here as the browser gave itself", async () => {
  const key = await generatePersonKey();
  const own = await ownNameOf(key.id);
  expect(own).toMatch(/^[a-z]+-[a-z]+-[a-z0-9]{6}$/);
  expect(await ownNameOf(key.id)).toBe(own);
  expect(await enter(key)).toMatchObject({ name: own, visitor: true });
});

it("a visitor brings the application they made in their browser", async () => {
  const key = await generatePersonKey();
  const own = await ownNameOf(key.id);
  await make(`${own}/one`, 2 * MB);
  const { token } = await enter(key);
  expect(await move(`${own}/one`, token)).toMatchObject({ ok: true });
  expect((await run(`${own}/one`, token, "size", "/a.bin")).value).toBe(2 * MB);
  // it is in the list, and its size counts at once
  const use = (await ask("GET", "/applications/use", undefined, token)).body;
  expect(use.bytes).toBeGreaterThan(2 * MB);
  expect((await ask("GET", "/applications", undefined, token)).body.applications).toMatchObject([
    { runtime: `${own}/one`, mine: true },
  ]);
});

it("whoever signs in under another name brings what they made before", async () => {
  // a second browser of Ann's, which made something on its own
  const laptop = await generatePersonKey();
  const own = await ownNameOf(laptop.id);
  await make(`${own}/one`);
  await there.api("profile", "ann", "enroll", laptop.id, {
    ...{ id: "recovery", expires: Date.now() + 60_000, recover: true },
  });
  const signIn = (own?: boolean) =>
    prove("/auth/sign-in", laptop, "sign-in", "ann", { name: "ann", ...(own ? { own } : {}) });
  expect((await signIn()).body.also).toBeUndefined();
  const signed = (await signIn(true)).body;
  expect(signed).toMatchObject({ name: "ann", also: [own] });
  expect(await move(`${own}/one`, signed.token)).toMatchObject({ ok: true });
  expect((await run(`${own}/one`, signed.token, "size", "/a.bin")).value).toBe(1000);
  // and nobody else gets that name
  const again = await prove("/auth/sign-in", laptop, "sign-in", own, { name: own });
  expect(again.status).toBe(401);
});

it("an application that went back to the browser is not in the server's list, nor in the way", async () => {
  const key = await generatePersonKey();
  const own = await ownNameOf(key.id);
  const runtime = `${own}/one`;
  await make(runtime);
  const { token } = await enter(key);
  const listed = async () =>
    (await ask("GET", "/applications", undefined, token)).body.applications as {
      id: string;
      name: string;
    }[];
  await move(runtime, token);
  const [before] = await listed();
  const ends = departures(await tab.moving(), memoryLog(), (request) => there.fetch(request));
  const token2 = { token: await tab.login(own), theirToken: token };
  expect(await ends.take({ runtime, to: `http://${ADDRESS}`, ...token2 })).toMatchObject({
    ok: true,
  });
  expect(await listed()).toEqual([]);
  // it comes again as what it was
  expect(await move(runtime, token)).toMatchObject({ ok: true });
  expect(await listed()).toMatchObject([{ id: before?.id, name: before?.name }]);
  await departures(await tab.moving(), memoryLog(), (r) => there.fetch(r)).take({
    ...{ runtime, to: `http://${ADDRESS}`, ...token2 },
  });
  // a host's list from before still has it
  await there.api("profile", "host:people", "hostApplication", runtime, {
    ...{ kind: app.id, owner: own, members: {} },
  });
  const asked = { name: "ann", ask: "delete-person", about: own };
  const subject = deviceSubject("delete-person", "ann", own);
  expect((await prove("/auth/people", ann, "device", subject, asked)).status).toBe(200);
  expect((await prove("/auth/sign-in", key, "sign-in", own, { name: own })).status).toBe(401);
});

it("takes no more from a visitor than they may have", async () => {
  await limits({ applications: 1, storage: 1 * MB });
  const key = await generatePersonKey();
  const own = await ownNameOf(key.id);
  const { token } = await enter(key);
  await make(`${own}/large`, 2 * MB);
  expect(await move(`${own}/large`, token)).toMatchObject({
    ok: false,
    reasons: [{ kind: "room" }],
  });
  await make(`${own}/one`);
  await make(`${own}/two`);
  expect(await move(`${own}/one`, token)).toMatchObject({ ok: true });
  expect(await move(`${own}/two`, token)).toMatchObject({
    ok: false,
    reasons: [{ kind: "permission" }],
  });
  // nor the address of somebody else
  await make("ann/mine");
  expect(await move("ann/mine", token)).toMatchObject({ ok: false });
});
