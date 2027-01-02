// What an application uses is counted by day, and a full storage takes no contents
// (statewalker/statewalker-root#1363).

import { randomBytes } from "node:crypto";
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
import { afterEach, expect, it } from "vitest";
import { localHost } from "../src/index.js";

const ID = "org.example.store";
const SPEC = { backend: "sqlite", root: "files" };
const MB = 1024 * 1024;
type Write = (path: string, size: number) => Promise<unknown>;
// /a.txt takes longer than the runtime waits before it reports: a report made during the call
// doesn't see the file
const LONG = 300;
const server = defineServer({
  // random, since files are kept compressed
  write: async (ctx, path: string, size: number) => {
    if (path === "/a.txt") await new Promise((done) => setTimeout(done, LONG));
    return (await ctx.files(SPEC)).write(path, [randomBytes(size)]);
  },
  size: async (ctx, path: string) => (await readFile(await ctx.files(SPEC), path)).length,
  remove: async (ctx, path: string) => ctx.files(SPEC).then((files) => files.remove(path)),
  // in a keyed instance, which the runtime does not see called
  apart: async (ctx, key: string, size: number) =>
    void (await (ctx.instances.get(key) as unknown as typeof ctx & { write: Write }).write(
      "/a.txt",
      size,
    )),
  ask: async (ctx, modelTokens: number) => ctx.used?.({ modelTokens }),
});
const Server = adapterToken<Remote<typeof server>>(`${ID}/server`);
const Do = commandToken(`${ID}/do`, {
  title: "Do",
  input: s.json<{ what: "write" | "size" | "remove" | "ask" | "apart"; args: unknown[] }>({
    type: "object",
  }),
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

let host: ReturnType<typeof localHost>;
const open = (env: Record<string, string> = {}) => {
  host = localHost(newCatalog([app], [store]), { env });
};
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
const api = (token: string, id: string, method: string, ...args: unknown[]) =>
  ask("POST", `/runtimes/${id}/api/${method}`, token, { args });
const create = (token: string, id: string) =>
  api(token, id, "create", { id, owner: id.split("/")[0], application: app.id });
const run = (token: string, id: string, what: string, ...args: unknown[]) =>
  api(token, id, "run", Do.id, { what, args });
const told = (id: string) => host.api("runtime", id, "reportUse");
const use = async (token: string, month = "") =>
  (await ask("GET", `/applications/use?month=${month}`, token)).body;

it("counts what an application used, for its owner and nobody else", async () => {
  open();
  const signIn = async (user: string) =>
    (await ask("POST", "/auth/dev-login", "", { user })).body.token as string;
  const [ann, bob] = [await signIn("ann"), await signIn("bob")];
  await create(ann, "ann/one");
  await create(ann, "ann/two");
  await api(ann, "ann/one", "share", "bob", "editor");
  await told("ann/one");
  const before = (await use(ann)).applications.find((a: { requests: number }) => a.requests > 0);
  await run(ann, "ann/one", "write", "/a.txt", 2 * MB);
  await run(bob, "ann/one", "size", "/a.txt");
  await run(ann, "ann/one", "ask", 1200);
  await run(ann, "ann/one", "ask", 300);
  await told("ann/one");
  await told("ann/two");

  const mine = await use(ann);
  expect(mine.limit).toBeUndefined();
  expect(mine.applications).toHaveLength(2);
  const [one, two] = mine.applications;
  expect(one).toMatchObject({
    modelTokens: 1500,
    requests: before.requests + 4,
    name: before.name,
  });
  expect(one.held).toBeGreaterThan(2 * MB);
  expect(one.held).toBeLessThan(3 * MB);
  expect(one.rowsWritten).toBeGreaterThan(before.rowsWritten);
  expect(one.rowsRead).toBeGreaterThan(before.rowsRead);
  expect(one.minutes).toBeGreaterThan(0);
  expect(two.held).toBeLessThan(MB);
  expect(mine.bytes).toBe(one.held + two.held);
  expect(mine.days).toEqual([expect.objectContaining({ modelTokens: 1500 })]);

  // what is gone from the storage is no longer held; the day keeps the most it held
  await run(ann, "ann/one", "remove", "/a.txt");
  await told("ann/one");
  const after = (await use(ann)).applications.find((a: { id: string }) => a.id === one.id);
  expect(after.held).toBeLessThan(MB);
  expect(after.bytes).toBe(one.bytes);

  await run(ann, "ann/one", "apart", "k", MB);
  await told("ann/one");
  expect((await use(ann)).bytes).toBeGreaterThan(after.held + two.held + MB);

  expect((await use(bob)).applications).toEqual([]);
  expect((await use(ann, "2020-01")).applications).toEqual([]);
  expect((await ask("GET", "/applications/use")).status).toBe(401);
});

it("a full storage takes no contents; reading and deleting work, and make room", async () => {
  open({ AUTH_DEV: "0", AUTH_HOST: "app.example", AUTH_SETUP: "1", AUTH_OPEN: "1" });
  const prove = async (
    path: string,
    key: PersonKey,
    purpose: ProofSubject["purpose"],
    subject: string,
    body: object = {},
  ) => {
    const { challenge } = (await ask("POST", "/auth/challenge", "", {})).body;
    const signature = await proofOf(key, { purpose, host: "app.example", subject, challenge });
    return ask("POST", path, "", { ...body, person: key.id, challenge, signature });
  };
  const keeper = await generatePersonKey();
  await prove("/auth/setup", keeper, "enroll", setupSubject("ann"), { name: "ann" });
  const limit = (limits: unknown) => {
    const about = JSON.stringify(limits);
    return prove("/auth/people", keeper, "device", deviceSubject("limits", "ann", about), {
      ...{ name: "ann", ask: "limits", about },
    });
  };
  expect((await limit({ visitor: { storage: -1 } })).status).toBe(400);
  expect((await limit({ visitor: { storage: 2 * MB, applications: 2 } })).body.limits).toEqual({
    visitor: { storage: 2 * MB, applications: 2 },
  });

  const { name, token } = (await prove("/auth/enter", await generatePersonKey(), "enroll", ENTER))
    .body;
  const [one, two] = [`${name}/one`, `${name}/two`];
  await create(token, one);
  await create(token, two);
  expect((await create(token, `${name}/three`)).status).toBe(403);
  expect((await run(token, one, "write", "/a.txt", MB)).status).toBe(200);
  await told(one);
  // the first one's use counts for the second one
  await told(two);
  const refused = await run(token, two, "write", "/b.txt", MB);
  expect(refused.body.error).toMatchObject({
    code: "storage-refused",
    message: expect.stringMatching(/Your storage here is full/),
  });
  expect((await run(token, two, "size", "/b.txt")).body.value ?? 0).toBe(0);
  // within one call after the other, what was left is not given twice
  expect((await run(token, one, "write", "/c.txt", MB)).status).not.toBe(200);
  expect((await run(token, one, "apart", "k", MB)).status).not.toBe(200);
  expect((await run(token, one, "size", "/a.txt")).body.value).toBe(MB);

  expect((await run(token, one, "remove", "/a.txt")).status).toBe(200);
  await told(one);
  await told(two);
  expect((await run(token, two, "write", "/b.txt", MB)).status).toBe(200);
  expect(await use(token)).toMatchObject({ limit: 2 * MB });

  // full again, until the limit is lifted
  await told(two);
  await told(one);
  expect((await run(token, two, "write", "/c.txt", MB)).status).not.toBe(200);
  expect((await run(token, two, "apart", "k", MB)).status).not.toBe(200);
  // what comes to a host is full there when that host says so, not because it was elsewhere
  await host.api("runtime", two, "arrived");
  expect((await run(token, two, "write", "/d.txt", MB)).status).toBe(200);
  await told(two);
  expect((await run(token, two, "write", "/c.txt", MB)).status).not.toBe(200);
  expect((await limit({ visitor: {} })).status).toBe(200);
  await told(two);
  expect((await run(token, two, "write", "/c.txt", MB)).status).toBe(200);
  expect((await run(token, two, "apart", "k", MB)).status).toBe(200);
}, 20_000);
