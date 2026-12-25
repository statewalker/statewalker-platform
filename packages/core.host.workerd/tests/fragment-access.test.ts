// On Cloudflare a fragment's server half runs in the fragment's own Worker (#428). What it checks
// for a caller (`ctx.access.check`) and what it emits reach the app runtime through a service
// binding back to the runtime's Worker (RUNTIME_SERVICE, the runtime's RuntimeEntrypoint), as on
// every other host; with no way to ask, a check for a caller answers no access, never admin.

import { DatabaseSync } from "node:sqlite";
import { type AnyFragment, newCatalog, withServer } from "@statewalker/core.sdk";
import markdownRuntime from "@statewalker/fragment.markdown";
import markdownPackage from "@statewalker/fragment.markdown/package.json" with { type: "json" };
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import searchRuntime from "@statewalker/fragment.search";
import { server as searchServer } from "@statewalker/fragment.search/server";
import wikiRuntime from "@statewalker/fragment.wiki";
import wikiPackage from "@statewalker/fragment.wiki/package.json" with { type: "json" };
import { server as wikiServer } from "@statewalker/fragment.wiki/server";
import { expect, test } from "vitest";
import { cloudflareConfig, workerdConfig } from "../src/index.js";
import { fragmentWorker, runtimeWorker } from "../src/workers.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const search = withServer(searchRuntime, searchServer);
// wiki's halves are built apart: its runtime half, its server part, its package's version
const wiki = withServer(wikiRuntime, wikiServer, { version: wikiPackage.version });

// markdown's halves are built apart: its runtime half, its server part, its package's version
const markdown = withServer(markdownRuntime, markdownServer, { version: markdownPackage.version });

const RT = "alice/notes";
const PUBLIC = "resource://notes/a.md";
const SECRET = "resource://notes/secret/b.md";
const BOB = { appRuntime: RT, principal: "bob", role: "editor" as const };

/** A Durable Object's ctx as the cells use it: SQLite storage, an alarm. */
function doCtx() {
  const db = new DatabaseSync(":memory:");
  return {
    storage: {
      sql: {
        exec: (q: string, ...b: unknown[]) => {
          const st = db.prepare(q);
          const rows = st.columns().length
            ? st.all(...(b as never[]))
            : (st.run(...(b as never[])), []);
          return { toArray: () => rows, one: () => rows[0] };
        },
      },
      transaction: async <T>(f: () => Promise<T>) => f(),
      setAlarm() {},
      deleteAlarm() {},
    },
  };
}

type Instance = { call(method: string, args: unknown[]): Promise<unknown> };
const instanceOf = (fragment: AnyFragment, env: object): Instance =>
  new (fragmentWorker(fragment).FragmentDO as unknown as new (c: unknown, e: unknown) => Instance)(
    doCtx(),
    env,
  );

/** What each fragment answers bob from its instance, for URIs it holds. */
async function seen(fragment: AnyFragment, env: object): Promise<unknown> {
  const instance = instanceOf(fragment, env);
  const invoke = (method: string, args: unknown[], envelope?: object) =>
    instance.call("invoke", [RT, fragment.id, method, args, envelope]);
  if (fragment === markdown) {
    await invoke("opened", [SECRET]);
    await invoke("opened", [PUBLIC]);
    return invoke("list", [], BOB);
  }
  return invoke("visible", [[PUBLIC, SECRET]], BOB);
}

/** The runtime Worker's entrypoint as the fragment Worker's binding reaches it: bob may read
 * PUBLIC, not SECRET; every call it got is kept. */
function runtimeService() {
  const calls: { name: string; method: string; args: unknown[] }[] = [];
  return {
    calls,
    RUNTIME_SERVICE: {
      call: async (name: string, method: string, args: unknown[]) => {
        calls.push({ name, method, args });
        if (method !== "accessCheck") return undefined;
        const [, uris] = args as [unknown, string[]];
        return Object.fromEntries(uris.map((u) => [u, u === SECRET ? "hidden" : "write"]));
      },
    },
  };
}

for (const fragment of [search, wiki, markdown])
  test(`${fragment.id} on Cloudflare: a caller with a hidden path gets nothing of it`, async () => {
    // with no way back to its runtime, the instance answers no access: nothing at all
    expect(await seen(fragment, {})).toEqual([]);
    // through the binding to the runtime's Worker: what bob may read, and no more
    const service = runtimeService();
    expect(await seen(fragment, service)).toEqual([PUBLIC]);
    expect(service.calls.map((c) => [c.name, c.method])).toContainEqual([RT, "accessCheck"]);
  });

test("on Cloudflare, an instance's events reach its app runtime through the binding", async () => {
  const emitter = {
    ...search,
    id: "org.example.emitter",
    server: { ping: (ctx: { emit(e: unknown): void }) => ctx.emit({ type: "pinged" }) },
  } as unknown as AnyFragment;
  const service = runtimeService();
  await instanceOf(emitter, service).call("invoke", [RT, emitter.id, "ping", []]);
  await new Promise((r) => setTimeout(r, 0));
  expect(service.calls).toContainEqual({
    name: RT,
    method: "instanceEvent",
    args: [emitter.id, { type: "pinged" }],
  });
});

test("the runtime Worker's entrypoint answers a fragment Worker only its access checks, events and job nudges", async () => {
  const { RuntimeEntrypoint } = runtimeWorker(newCatalog([], [search]));
  const got: unknown[] = [];
  const entry = new (
    RuntimeEntrypoint as unknown as new (
      c: unknown,
      e: unknown,
    ) => { call(name: string, method: string, args: unknown[]): Promise<unknown> }
  )(
    {},
    {
      RUNTIME: {
        getByName: (name: string) => ({
          call: async (method: string, args: unknown[]) => {
            got.push([name, method, args]);
            return { [PUBLIC]: "read" };
          },
        }),
      },
    },
  );
  expect(await entry.call(RT, "accessCheck", [BOB, [PUBLIC]])).toEqual({ [PUBLIC]: "read" });
  await entry.call(RT, "instanceEvent", [search.id, { type: "x" }]);
  // a job's start and reports name the job only: the runtime reads it back from the fragment's
  // instance (statewalker/statewalker-root#880)
  await entry.call(RT, "jobStarted", [search.id, "j1"]);
  await entry.call(RT, "jobUpdate", ["j1"]);
  for (const method of ["share", "setRules", "dump", "run"])
    await expect(entry.call(RT, method, [])).rejects.toThrow(/not answered/);
  expect(got).toEqual([
    [RT, "accessCheck", [BOB, [PUBLIC]]],
    [RT, "instanceEvent", [search.id, { type: "x" }]],
    [RT, "jobStarted", [search.id, "j1"]],
    [RT, "jobUpdate", ["j1"]],
  ]);
});

test("the Cloudflare configuration binds each fragment Worker back to the runtime's Worker", () => {
  const config = cloudflareConfig(newCatalog([], [search, wiki, markdown]), {
    prefix: "pm",
    compatibilityDate: "2026-11-01",
  });
  expect(config.fragments).toHaveLength(3);
  for (const { config: worker } of config.fragments)
    expect(worker.services).toEqual([
      { binding: "RUNTIME_SERVICE", service: "pm", entrypoint: "RuntimeEntrypoint" },
    ]);
});

test("a fragment's Worker binds the files shipped for it, where the application has some", () => {
  const declares = (id: string) => ({ ...search, id, bindings: { shipped: true as const } });
  const shipping = declares("org.example.model");
  const config = cloudflareConfig(newCatalog([], [shipping, declares("org.example.none"), wiki]), {
    prefix: "pm",
    compatibilityDate: "2026-11-01",
    ships: (id) => id === shipping.id || id === wiki.id,
  });
  const assets = Object.fromEntries(config.fragments.map((f) => [f.id, f.config.assets]));
  // no request is ever answered with one: the Worker's code alone reads them
  expect(assets).toEqual({
    [shipping.id]: {
      directory: "shipped",
      binding: "SHIPPED",
      html_handling: "none",
      not_found_handling: "none",
      run_worker_first: true,
    },
  });
  expect(config.runtime.assets).toBeUndefined();
});

test("workerd gives the shipped files as a disk it can only read", () => {
  const options = {
    name: "app",
    modules: [{ name: "worker.js", esModule: "worker.js" }],
    compatibilityDate: "2026-11-01",
    address: "127.0.0.1:8080",
    data: "/data",
  };
  const { capnp, disks } = workerdConfig({ ...options, shipped: "/app/shipped" });
  expect(capnp).toContain('(name = "shipped", disk = (path = "/app/shipped", writable = false))');
  expect(capnp).toContain('(name = "SHIPPED", service = "shipped")');
  expect(disks).not.toContain("/app/shipped");
  expect(workerdConfig(options).capnp).not.toContain("SHIPPED");
});
