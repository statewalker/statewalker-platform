// What an app runtime is made of, and whether a host can take it (statewalker/statewalker-root#1221):
// the source's `parts`, and the target's `canTake` with every reason why not.

import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import type { RuntimeParts, TakeAnswer } from "@statewalker/core.host";
import { flowsFragment, flowsTokens } from "@statewalker/core.host/testing";
import {
  type Application,
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type ServerContext,
  workflowNameOf,
  workflowScopeOf,
} from "@statewalker/core.sdk";
import { issueToken } from "@statewalker/core.sdk/access/tokens";
import { registerHostRoom } from "@statewalker/core.sdk/files";
import { s } from "@statewalker/core.sdk/schema";
import { afterEach, expect, test } from "vitest";
import { localHost } from "../src/index.js";

const FLOWS = "org.example.flows";
const KEYED = "org.example.keyed";
const IDLE = "org.example.idle";
const Put = commandToken(`${KEYED}/put`, {
  title: "Put",
  input: s.json<{ key: string }>({ type: "object" }),
  output: s.json<null>({}),
});
const keyedServer = defineServer({ put: ({ key }: ServerContext) => key ?? null });
interface KeyedApi {
  put(key: string): Promise<unknown>;
}
const Keyed = adapterToken<KeyedApi>(`${KEYED}/keyed`);
const keyed = defineFragment({
  id: KEYED,
  server: keyedServer,
  contributes: [
    adapter<KeyedApi, typeof keyedServer>(Keyed, (f) => ({
      put: (key) => f.instance(key).server.put(),
    })),
    command(Put, async (ctx, { key }) => {
      await ctx.get(Keyed).put(key);
      return null;
    }),
  ],
});
const idle = defineFragment({ id: IDLE, server: defineServer({ never: () => null }) });
const app = (version = "1.0.0"): Application => ({
  id: "org.example.app.parts",
  version,
  fragments: [FLOWS, KEYED, IDLE],
});
const flowing = { ...flowsFragment(FLOWS), version: "1.0.0" };
const catalog = newCatalog([app()], [flowing, keyed, idle]);

type Host = ReturnType<typeof localHost>;
const hosts: Host[] = [];
const host = (...args: Parameters<typeof localHost>) => {
  const h = localHost(...args);
  hosts.push(h);
  return h;
};
afterEach(async () => {
  registerHostRoom(async () => undefined);
  await Promise.all(hosts.splice(0).map((h) => h.close()));
});

const create = (h: Host, id: string, mounts?: unknown[]) =>
  h.api("runtime", id, "create", {
    id,
    owner: id.split("/")[0],
    application: app().id,
    ...(mounts ? { mounts } : {}),
  });
const partsOf = (h: Host, id: string) => h.api("runtime", id, "parts") as Promise<RuntimeParts>;
/** `method` over HTTP, as another host or a page asks it. */
const http = async (h: Host, user: string, id: string, method: string, ...args: unknown[]) => {
  const res = await h.fetch(
    new Request(`http://local/runtimes/${id}/api/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${await h.login(user)}` },
      body: JSON.stringify({ args }),
    }),
  );
  return { status: res.status, body: (await res.json()) as { value: never } };
};
const take = async (h: Host, parts: RuntimeParts, user = "alice") =>
  (await http(h, user, parts.id, "canTake", parts)).body.value as TakeAnswer;
const kinds = ({ reasons }: TakeAnswer) => reasons.map((r) => [r.kind, r.subject]);

test("a runtime lists its objects, keyed instances and the Workflow instances it started", async () => {
  const h = host(catalog);
  const flows = flowsTokens(FLOWS);
  for (const id of ["alice/one", "bob/one"]) {
    await create(h, id);
    await h.api("runtime", id, "run", Put.id, { key: "k2" });
    await h.api("runtime", id, "run", Put.id, { key: "k1" });
    await h.api("runtime", id, "run", flows.Start.id, { id: `of-${id[0]}`, nap: "1 hour" });
  }
  const parts = await partsOf(h, "alice/one");
  expect(parts.objects).toEqual([
    { kind: "runtime", name: "alice/one" },
    { kind: "fragment", name: `alice/one/${FLOWS}` },
    { kind: "fragment", name: `alice/one/${KEYED}` },
    { kind: "fragment", name: `alice/one/${KEYED}:k1` },
    { kind: "fragment", name: `alice/one/${KEYED}:k2` },
  ]);
  // by its own instances' ids: the engine holds bob's beside it
  expect(parts.workflows).toEqual([
    {
      workflow: workflowNameOf(FLOWS, "count"),
      instance: `${await workflowScopeOf("alice/one")}of-a`,
    },
  ]);
  expect(parts.fragments.map((f) => f.id).sort()).toEqual([FLOWS, IDLE, KEYED]);
  expect(parts.bytes).toBeGreaterThan(0);
}, 30_000);

test("a host takes an application it can run, and asking leaves nothing at its address", async () => {
  const from = host(catalog);
  await create(from, "alice/one");
  const parts = await partsOf(from, "alice/one");
  const data = mkdtempSync(`${tmpdir()}/parts-`);
  const to = host(catalog, { data });
  expect(await take(to, parts)).toEqual({ ok: true, reasons: [] });
  const id = (to.env.RUNTIME as unknown as DurableObjectNamespace)
    .idFromName("alice/one")
    .toString();
  const files = () =>
    readdirSync(data, { recursive: true }).filter((f) => String(f).endsWith(`${id}.sqlite`));
  expect(files()).toEqual([]);
  await create(to, "alice/one");
  expect(files()).toHaveLength(1);
});

interface DurableObjectNamespace {
  idFromName(name: string): { toString(): string };
}

test("a person who may not bring it, or has one there, is told so", async () => {
  const from = host(catalog);
  await create(from, "alice/one");
  const parts = await partsOf(from, "alice/one");
  const to = host(catalog);
  expect(kinds(await take(to, parts, "bob"))).toEqual([["permission", undefined]]);
  // nor as an owner of that name's address
  expect(kinds(await take(to, { ...parts, owner: "bob" }, "bob"))).toEqual([
    ["permission", undefined],
  ]);
  await create(to, "alice/one");
  expect(kinds(await take(to, parts))).toEqual([["address", undefined]]);
  const anonymous = await to.fetch(
    new Request("http://local/runtimes/alice/one/api/canTake", {
      method: "POST",
      body: JSON.stringify({ args: [parts] }),
    }),
  );
  expect(anonymous.status).toBe(401);
  expect((await http(to, "alice", "alice/one", "canTake", { id: "alice/one" })).status).toBe(400);
  // what an application is made of is its owner's to know
  await from.api("runtime", "alice/one", "share", "bob", "admin");
  expect((await http(from, "bob", "alice/one", "parts")).status).toBe(403);
});

test("an address of a team that another member's application has is taken, until its purge", async () => {
  const from = host(catalog);
  await create(from, "team/x");
  const parts = { ...(await partsOf(from, "team/x")), owner: "bob" };
  const to = host(catalog, { env: { RUNTIME_REMOVAL_DAYS: "0" } });
  await to.ready;
  const bob = issueToken(to.env.AUTH_SECRET_KEY as string, "bob", { teams: ["team"] });
  const ask = async () => {
    const res = await to.fetch(
      new Request("http://local/runtimes/team/x/api/canTake", {
        method: "POST",
        headers: { authorization: `Bearer ${bob}` },
        body: JSON.stringify({ args: [parts] }),
      }),
    );
    return kinds(((await res.json()) as { value: TakeAnswer }).value);
  };
  expect(await ask()).toEqual([]);
  const bring = () =>
    to.api("runtime", "team/x", "create", { id: "team/x", owner: "alice", application: app().id });
  await bring();
  const put = () => to.api("runtime", "team/x", "run", Put.id, { key: "k1" });
  await put();
  expect(await ask()).toEqual([["address", undefined]]);
  await to.api("runtime", "team/x", "removeRuntime");
  await to.runAlarms(Date.now() + 1);
  expect(await ask()).toEqual([]);
  // made anew while its object is still awake, it records its instances again
  await bring();
  await put();
  expect((await partsOf(to, "team/x")).objects).toHaveLength(3);
});

test("missing and older versions are reasons, newer ones are not", async () => {
  const from = host(catalog);
  await create(from, "alice/one");
  const parts = await partsOf(from, "alice/one");
  const newer = { ...parts, application: { ...parts.application, version: "0.9.0" } };
  expect(await take(host(catalog), newer)).toEqual({ ok: true, reasons: [] });
  const older = {
    ...parts,
    application: { ...parts.application, version: "1.1.0" },
    fragments: [
      { id: FLOWS, version: "2.0.0" },
      { id: "org.example.gone", version: "1.0.0" },
      { id: KEYED, version: "1.0.0", archive: "0123456789abcdef" },
    ],
  };
  const answer = await take(host(catalog), older);
  expect(kinds(answer)).toEqual([
    ["version", app().id],
    ["version", FLOWS],
    ["version", "org.example.gone"],
    ["version", KEYED],
  ]);
});

test("storages that stay behind are reasons the application can go without", async () => {
  const from = host(catalog);
  await create(from, "alice/one", [
    "notes",
    { name: "disk", files: { backend: "node", root: "/srv/docs" } },
    { name: "bucket", files: { backend: "s3" } },
  ]);
  const parts = await partsOf(from, "alice/one");
  const mine = { name: "mine", backend: "node", profile: true as const };
  const answer = await take(host(catalog), { ...parts, storages: [...parts.storages, mine] });
  expect(answer.ok).toBe(false);
  expect(kinds(answer)).toEqual([
    ["storage", "disk"],
    ["storage", "bucket"],
    ["storage", "mine"],
  ]);
  expect(answer.reasons.every((r) => r.optional)).toBe(true);
  expect(JSON.stringify(parts)).not.toContain("/srv/docs");
});

test("too little room is a reason; a host that can't tell gives none", async () => {
  const from = host(catalog);
  await create(from, "alice/one");
  const parts = await partsOf(from, "alice/one");
  const to = host(catalog);
  registerHostRoom(async () => parts.bytes - 1);
  expect(kinds(await take(to, parts))).toEqual([["room", undefined]]);
  registerHostRoom(async () => parts.bytes);
  expect((await take(to, parts)).ok).toBe(true);
});
