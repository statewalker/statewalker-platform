// The Worker shells built from a catalog: the runtime's Worker answers through the edge, and a
// fragment's Worker serves only its own fragment's instances.

import { DatabaseSync } from "node:sqlite";
import { defineFragment, newCatalog } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { cloudflareConfig, runtimeOf } from "../src/index.js";
import { fragmentWorker, runtimeWorker } from "../src/workers.js";

const notes = defineFragment({ id: "org.example.notes", version: "1.0.0", contributes: () => [] });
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

test("the Cloudflare configurations come from the catalog", () => {
  const config = cloudflareConfig(catalog, { prefix: "pm", compatibilityDate: "2026-11-01" });
  expect(config.runtime.name).toBe("pm");
  expect(config.fragments.map((f) => f.id)).toEqual([]);
});

const builder = defineFragment({
  id: "org.example.builder",
  version: "1.0.0",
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
  contributes: () => [],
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

test("the Cloudflare configuration binds a Worker Loader only on the Worker of a fragment that declares it", () => {
  const server = { ping: () => "pong" };
  const plain = defineFragment({ id: "org.example.plain", version: "1.0.0", server });
  const config = cloudflareConfig(newCatalog([], [builder, plain]), {
    prefix: "pm",
    compatibilityDate: "2026-11-01",
  });
  const of = (id: string) => config.fragments.find((f) => f.id === id)?.config;
  expect(of(builder.id)?.worker_loaders).toEqual([{ binding: "LOADER" }]);
  expect(of(plain.id)?.worker_loaders).toBeUndefined();
  expect(config.runtime.worker_loaders).toBeUndefined();
});

// Workflows on Cloudflare (statewalker/statewalker-root#877): a Workflow runs where its class is
// exported, a fragment's server module, so its fragment's Worker declares it; its name is
// prefixed with that Worker's, as Workflow names are an account's.
test("the Cloudflare configurations declare a fragment's Workflows in its Worker", () => {
  const exporter = defineFragment({
    id: "org.example.export",
    version: "1.0.0",
    server: { ping: () => "pong" },
    contributes: () => [],
  });
  const config = cloudflareConfig(newCatalog([], [notes, exporter]), {
    prefix: "pm",
    compatibilityDate: "2026-11-01",
    workflows: { [exporter.id]: [{ binding: "EXPORT", name: "export", className: "Export" }] },
  });
  expect(config.fragments.find((f) => f.id === exporter.id)?.config.workflows).toEqual([
    { binding: "EXPORT", name: "pm-org-example-export-export", class_name: "Export" },
  ]);
  expect(config.runtime.workflows).toBeUndefined();
  // a fragment with no Worker (no server half), or a name Cloudflare refuses, is an error
  expect(() =>
    cloudflareConfig(newCatalog([], [notes]), {
      prefix: "pm",
      compatibilityDate: "2026-11-01",
      workflows: { [notes.id]: [{ binding: "X", name: "x", className: "X" }] },
    }),
  ).toThrow(/no Worker/);
  expect(() =>
    cloudflareConfig(newCatalog([], [exporter]), {
      prefix: "pm",
      compatibilityDate: "2026-11-01",
      workflows: { [exporter.id]: [{ binding: "X", name: "a b", className: "X" }] },
    }),
  ).toThrow(/Workflow name/);
  // nor one whose binding the Worker has already (its instances, its Worker Loader)
  expect(() =>
    cloudflareConfig(newCatalog([], [builder]), {
      prefix: "pm",
      compatibilityDate: "2026-11-01",
      workflows: { [builder.id]: [{ binding: "LOADER", name: "x", className: "X" }] },
    }),
  ).toThrow(/binding "LOADER" is taken/);
});
