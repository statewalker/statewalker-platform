// The Worker shells built from a catalog: the runtime's Worker answers through the edge, and a
// fragment's Worker serves only its own fragment's instances.

import { DatabaseSync } from "node:sqlite";
import {
  defineFragment,
  defineServer,
  type Fragment,
  newCatalog,
  objectBindingOf,
  objectClassOf,
  workflowBindingOf,
} from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import {
  catalogWorkflows,
  cloudflareConfig,
  fragmentBinding,
  fragmentsOverServices,
  LOADED_WORKER_MEMORY_MB,
  runtimeOf,
  wantsBigFiles,
  withWranglerBigFiles,
  workerdConfig,
} from "../src/index.js";
import { fragmentWorker, runtimeWorker } from "../src/workers.js";

const notes = defineFragment({ id: "org.example.notes", contributes: [] });
const catalog = newCatalog([], [notes]);

test("the runtime's Worker: its Durable Object classes, and the edge as its fetch", async () => {
  const worker = runtimeWorker(catalog);
  expect(typeof worker.AppRuntimeDO).toBe("function");
  expect(typeof worker.FragmentDO).toBe("function");
  expect(typeof worker.ProfileDO).toBe("function");
  const res = await worker.default.fetch(new Request("http://local/nowhere"), {} as never);
  expect(res.status).toBe(404);
});

test("a fragment's Worker refuses an instance of another fragment", async () => {
  const { FragmentEntrypoint } = fragmentWorker(notes);
  const entry = new (
    FragmentEntrypoint as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => {
      call(name: string, method: string, args?: unknown[]): Promise<unknown>;
    }
  )({}, { INSTANCE: { getByName: () => ({ call: async () => "called" }) } });
  await expect(entry.call("alice/notes/org.example.other", "describe")).rejects.toThrow(
    /is not an instance/,
  );
  expect(await entry.call("alice/notes/org.example.notes", "describe")).toBe("called");
  expect(runtimeOf("alice/notes/org.example.notes", notes.id)).toBe("alice/notes");
});

test("a fragment's Worker reaches its keyed instances, the key the one the name says", async () => {
  const { FragmentEntrypoint } = fragmentWorker(notes);
  const calls: [string, string, unknown[]][] = [];
  const entry = new (
    FragmentEntrypoint as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => {
      call(name: string, method: string, args?: unknown[]): Promise<unknown>;
    }
  )(
    {},
    {
      INSTANCE: {
        getByName: (name: string) => ({
          call: async (method: string, args: unknown[]) => void calls.push([name, method, args]),
        }),
      },
    },
  );
  expect(runtimeOf("alice/notes/org.example.notes:run-1", notes.id)).toBe("alice/notes");
  await expect(entry.call("alice/notes/org.example.other:run-1", "invoke")).rejects.toThrow(
    /is not an instance/,
  );
  // a caller naming another runtime, fragment or key is overruled by the name
  await entry.call("alice/notes/org.example.notes:run-1", "invoke", [
    "bob/x",
    "org.example.other",
    "get",
    [],
    { appRuntime: "bob/x" },
    "run-2",
  ]);
  await entry.call("alice/notes/org.example.notes:run-1", "invoke", ["bob/x", "o", "get", []]);
  await entry.call("alice/notes/org.example.notes", "invoke", ["a", "b", "get", [], {}, "run-2"]);
  expect(calls).toEqual([
    [
      "alice/notes/org.example.notes:run-1",
      "invoke",
      ["alice/notes", notes.id, "get", [], { appRuntime: "bob/x" }, "run-1"],
    ],
    [
      "alice/notes/org.example.notes:run-1",
      "invoke",
      ["alice/notes", notes.id, "get", [], undefined, "run-1"],
    ],
    ["alice/notes/org.example.notes", "invoke", ["alice/notes", notes.id, "get", [], {}]],
  ]);
});

test("the runtime's namespace over services sends a keyed instance to its fragment's Worker", async () => {
  const seen: string[] = [];
  const ns = fragmentsOverServices({
    [fragmentBinding(notes.id)]: { call: async (name: string) => void seen.push(name) },
  });
  await ns.getByName("alice/notes/org.example.notes:run-1").call("invoke", [] as never);
  await ns.getByName("alice/notes/org.example.notes").call("invoke", [] as never);
  expect(seen).toEqual(["alice/notes/org.example.notes:run-1", "alice/notes/org.example.notes"]);
});

test("the Cloudflare configurations come from the catalog", () => {
  const config = cloudflareConfig(catalog, { prefix: "pm", compatibilityDate: "2026-11-01" });
  expect(config.runtime.name).toBe("pm");
  expect(config.fragments.map((f) => f.id)).toEqual([]);
});

const builder = defineFragment({
  id: "org.example.builder",
  bindings: { loader: true },
  server: {
    loaded: async (ctx) =>
      ctx.loader
        ? (
            await ctx.loader
              .get("w", () => ({ mainModule: "a.js", modules: {} }))
              .getEntrypoint()
              .fetch("http://w/")
          ).text()
        : "none",
  },
  contributes: [],
});

/** A Worker Loader whose loaded Workers answer "loaded". */
const LOADER = {
  get: () => ({ getEntrypoint: () => ({ fetch: async () => new Response("loaded") }) }),
};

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

test("on workerd and CellB, the Worker's LOADER reaches the fragments that declare it", async () => {
  const { FragmentDO } = runtimeWorker(newCatalog([], [builder, notes]));
  const instance = new (
    FragmentDO as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => { call(method: string, args: unknown[]): Promise<unknown> }
  )(doCtx(), { LOADER });
  expect(await instance.call("invoke", ["alice/b", builder.id, "loaded", []])).toBe("loaded");
});

test("on Cloudflare, a fragment's Worker gives its LOADER to its fragment", async () => {
  const { FragmentDO } = fragmentWorker(builder);
  const instance = new (
    FragmentDO as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => { call(method: string, args: unknown[]): Promise<unknown> }
  )(doCtx(), { LOADER });
  expect(await instance.call("invoke", ["alice/b", builder.id, "loaded", []])).toBe("loaded");
});

test("fragmentWorker's alarm port takes an instance's alarm instead of its storage (statewalker-root#995)", async () => {
  const timer = defineFragment({
    id: "org.example.timer",
    server: { arm: (ctx: { alarm: { set(at: number): void } }, at: number) => ctx.alarm.set(at) },
  });
  const sent: unknown[] = [];
  const own: number[] = [];
  const ctx = doCtx();
  ctx.storage.setAlarm = ((at: number) => void own.push(at)) as never;
  const { FragmentDO } = fragmentWorker(timer, {
    alarms: ({ ctx: c, kind }) => ({
      set: (at) => void sent.push({ name: c.id.name, kind, at }),
      delete: () => void sent.push({ name: c.id.name, kind, deleted: true }),
    }),
  });
  const instance = new (
    FragmentDO as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => { call(method: string, args: unknown[]): Promise<unknown> }
  )({ ...ctx, id: { name: "alice/t/org.example.timer" } }, {});
  await instance.call("invoke", ["alice/t", timer.id, "arm", [42]]);
  expect(sent).toEqual([{ name: "alice/t/org.example.timer", kind: "fragment", at: 42 }]);
  expect(own).toEqual([]);
});

test("the Cloudflare configuration binds a Worker Loader only on the Worker of a fragment that declares it", () => {
  const server = { ping: () => "pong" };
  const plain = defineFragment({ id: "org.example.plain", server });
  const config = cloudflareConfig(newCatalog([], [builder, plain]), {
    prefix: "pm",
    compatibilityDate: "2026-11-01",
  });
  const of = (id: string) => config.fragments.find((f) => f.id === id)?.config;
  expect(of(builder.id)?.worker_loaders).toEqual([{ binding: "LOADER" }]);
  expect(of(plain.id)?.worker_loaders).toBeUndefined();
  expect(config.runtime.worker_loaders).toBeUndefined();
});

test("the Cloudflare configuration declares a fragment's Durable Object classes in its Worker", () => {
  // statewalker/statewalker-root#942: the harness's objects live beside the fragment's instances
  const holder = defineFragment({
    id: "org.example.holder",
    bindings: {
      objects: [{ name: "COUNTER", module: "@example/holder/objects", export: "Counter" }],
    },
    server: { ping: () => "pong" },
    contributes: [],
  });
  const plain = defineFragment({
    id: "org.example.plain",
    server: { ping: () => "pong" },
  });
  const config = cloudflareConfig(newCatalog([], [holder, plain]), {
    prefix: "pm",
    compatibilityDate: "2026-11-01",
  });
  const of = (id: string) => config.fragments.find((f) => f.id === id)?.config;
  const className = objectClassOf(holder.id, "COUNTER");
  expect(of(holder.id)?.durable_objects.bindings).toEqual([
    { name: "INSTANCE", class_name: "FragmentDO" },
    { name: objectBindingOf(holder.id, "COUNTER"), class_name: className },
  ]);
  expect(of(holder.id)?.migrations).toEqual([
    { tag: "v1", new_sqlite_classes: ["FragmentDO"] },
    { tag: `object:${className}`, new_sqlite_classes: [className] },
  ]);
  expect(of(holder.id)?.compatibility_flags).toEqual(["nodejs_compat"]);
  expect(of(plain.id)?.durable_objects.bindings).toEqual([
    { name: "INSTANCE", class_name: "FragmentDO" },
  ]);
  expect(config.runtime.durable_objects.bindings.map((b) => b.class_name)).not.toContain(className);
});

// Workflows on Cloudflare (statewalker/statewalker-root#877, #879): a fragment's Workflows run in
// its own Worker, which exports a class for each (`fragmentWorker(f).workflows`), so that Worker
// declares them; each name carries the deployment's prefix, as Workflow names are an account's.
class Export {
  async run() {
    return "done";
  }
}

test("the Cloudflare configurations declare a fragment's Workflows in its Worker", () => {
  const exporter = defineFragment({
    id: "org.example.export",
    server: defineServer({ ping: () => "pong" }, { workflows: { export: Export } }),
    contributes: [],
  });
  const config = cloudflareConfig(newCatalog([], [notes, exporter]), {
    prefix: "pm",
    compatibilityDate: "2026-11-01",
  });
  expect(config.fragments.find((f) => f.id === exporter.id)?.config.workflows).toEqual([
    {
      binding: workflowBindingOf(exporter.id, "export"),
      name: "pm-org-example-export--export",
      class_name: "FragmentWorkflow__org_example_export__export",
    },
  ]);
  expect(config.runtime.workflows).toBeUndefined();
  // a fragment with no Worker (no server half) has nowhere to run them: one paired by hand
  const serverless: Fragment = {
    id: "org.example.serverless",
    bindings: { workflows: [{ name: "x", class: Export }] },
  };
  expect(() =>
    cloudflareConfig(newCatalog([], [serverless]), {
      prefix: "pm",
      compatibilityDate: "2026-11-01",
    }),
  ).toThrow(/no Worker/);
});

test("on workerd, the catalog's Workflows run in the app runtime's Worker", () => {
  const exporter = defineFragment({
    id: "org.example.export",
    server: defineServer({}, { workflows: { export: Export } }),
  });
  expect(catalogWorkflows(newCatalog([], [notes, exporter]))).toEqual([
    {
      binding: workflowBindingOf(exporter.id, "export"),
      name: "org-example-export--export",
      className: "FragmentWorkflow__org_example_export__export",
    },
  ]);
  const className = "FragmentWorkflow__org_example_export__export";
  expect(Object.keys(runtimeWorker(newCatalog([], [exporter])).workflows)).toEqual([className]);
  expect(Object.keys(fragmentWorker(exporter).workflows)).toEqual([className]);
});

test("the local workerd configuration binds a Worker Loader as LOADER only when asked, and serves it experimentally", () => {
  const base = {
    name: "app",
    modules: [{ name: "worker.js" }],
    compatibilityDate: "2026-11-01",
    address: "127.0.0.1:8799",
    data: "/tmp/data",
  };
  const plain = workerdConfig(base);
  expect(plain.capnp).not.toContain("workerLoader");
  expect(plain.args("c.capnp")).toEqual(["serve", "c.capnp"]);
  const loading = workerdConfig({ ...base, loader: true });
  const limited = (mb: number) => `(name = "LOADER", workerLoader = (limits = (memoryMb = ${mb})))`;
  expect(loading.capnp).toContain(limited(LOADED_WORKER_MEMORY_MB));
  // an application's own limit, 0 for none; one that names no limit gets the platform's
  const limitOf = (memoryMb?: number) => workerdConfig({ ...base, loader: { memoryMb } }).capnp;
  expect(limitOf(1024)).toContain(limited(1024));
  expect(limitOf(0)).toContain(limited(0));
  expect(limitOf()).toContain(limited(LOADED_WORKER_MEMORY_MB));
  expect(loading.args("c.capnp")).toEqual(["serve", "c.capnp", "--experimental"]);
});

test("a store for big files is bound where a fragment keeps some, on Cloudflare once it has a bucket", () => {
  const keeps = defineFragment({
    id: "org.example.maps",
    bindings: { bigFiles: true },
    server: defineServer({ x: () => 1 }),
  });
  const plain = defineFragment({ id: "org.example.plain", server: defineServer({ x: () => 1 }) });
  const both = newCatalog([], [keeps, plain]);
  const none = newCatalog([], [plain]);
  expect([wantsBigFiles(both), wantsBigFiles(none)]).toEqual([true, false]);

  const bound = { r2_buckets: [{ binding: "BIG_FILES", bucket_name: "big-files" }] };
  expect(withWranglerBigFiles(both, {})).toEqual(bound);
  expect(withWranglerBigFiles(both, bound, "another")).toBe(bound);
  expect(withWranglerBigFiles(none, {})).toEqual({});

  const options = { prefix: "pm", compatibilityDate: "2026-11-01" };
  const buckets = (bucket?: string) =>
    cloudflareConfig(both, { ...options, ...(bucket ? { bucket } : {}) }).fragments.flatMap(
      ({ id, config }) => (config.r2_buckets ? [[id, config.r2_buckets]] : []),
    );
  expect(buckets()).toEqual([]);
  expect(buckets("maps")).toEqual([[keeps.id, [{ binding: "BIG_FILES", bucket_name: "maps" }]]]);

  const base = {
    name: "app",
    modules: [{ name: "worker.js" }],
    compatibilityDate: "2026-11-01",
    address: "127.0.0.1:8799",
    data: "/tmp/data",
  };
  expect(workerdConfig(base).capnp).not.toContain("BIG_FILES");
  const { capnp, args } = workerdConfig({ ...base, bigFiles: true });
  expect(capnp).toContain('name = "BIG_FILES", r2Bucket');
  expect(args("c.capnp")).toContain("--experimental");
});
