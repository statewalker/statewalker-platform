// Whose facet a runtime's supervisor runs, over stand-ins for the loader and the facets: recorded
// at the first archive, the same for good, and forgotten with the runtime. What a facet reaches on
// a real host is devkit.app.node's tests/runtime-supervisor.test.ts.

import { expect, test } from "vitest";
import { runtimeSupervisor } from "../src/runtime-supervisor.js";

const release = { modules: {}, catalog: "catalog", hash: "0" };
const half = { file: "runtime.0123456789abcdef.js", hash: "0123456789abcdef", imports: [] };
const archive = {
  manifest: { id: "org.example.x", version: "1.0.0", package: "x", halves: { runtime: half } },
  files: { [half.file]: "" },
};
const resolved = { "org.example.x": { archive: "a".repeat(16) } };

type Scoped = { props: { scope?: { runtime: string; owner: string } } };

/** A supervisor whose facet answers with `answers`, and what it asked of its host. */
function supervisor(answers: Record<string, unknown>) {
  const kv = new Map<string, unknown>();
  const loaded: { id: string; scope: unknown }[] = [];
  const read: unknown[][] = [];
  const deleted: string[] = [];
  const { AppRuntimeDO } = runtimeSupervisor(release);
  const facet = { call: async (method: string) => answers[method] };
  const started = new Map<string, Promise<unknown>>();
  const object = new (
    AppRuntimeDO as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => {
      call(method: string, args?: unknown[]): Promise<unknown>;
      reload(runtime: string, repository: unknown): void;
      alarm(): Promise<void>;
    }
  )(
    {
      id: { name: "alice/a" },
      storage: {
        kv: {
          get: (k: string) => kv.get(k),
          put: (k: string, v: unknown) => void kv.set(k, v),
          delete: (k: string) => kv.delete(k),
        },
      },
      exports: {
        RuntimeNamespace: (o: Scoped) => o.props,
        RuntimeSupervision: (o: Scoped) => o.props,
      },
      facets: {
        get: (name: string, start: () => Promise<unknown>) => {
          const pending = started.get(name) ?? start();
          started.set(name, pending);
          return { call: (m: string) => pending.then(() => facet.call(m)) };
        },
        abort: (name: string) => void started.delete(name),
        delete: (name: string) => void deleted.push(name),
      },
    },
    {
      LOADER: {
        get: (id: string, code: () => Promise<{ env: { SUPERVISOR: Scoped["props"] } }>) => {
          const pending = code().then((c) => loaded.push({ id, scope: c.env.SUPERVISOR.scope }));
          return { getDurableObjectClass: () => pending };
        },
      },
      STORE: {
        getByName: () => ({
          call: async (_: string, args: unknown[]) => {
            read.push(args);
            return archive;
          },
        }),
      },
    },
  );
  const settled = () => new Promise((done) => setTimeout(done));
  return { object, kv, loaded, read, deleted, settled };
}

test("the first archive records whose facet it is, and no later change names another", async () => {
  const { object, loaded, read, settled } = supervisor({
    resolvedOf: { owner: "bob", archive: "b" },
  });
  await object.call("describe");
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");
  object.reload("alice/a", { owner: "bob", resolved: { ...resolved, y: { archive: "b" } } });
  await object.call("describe");
  await settled();

  // the host's own code is shared; installed code is loaded for this runtime alone
  const scope = { runtime: "alice/a", owner: "alice" };
  expect(loaded).toEqual([
    { id: "runtime@", scope: undefined },
    { id: expect.stringMatching(/^alice\/a\/runtime@./), scope },
    { id: expect.stringMatching(/^alice\/a\/runtime@./), scope },
  ]);
  expect(read.map(([owner]) => owner)).toEqual(["alice", "alice", "alice"]);
  expect(await object.call("resolvedOf", ["org.example.x"])).toEqual({
    owner: "alice",
    archive: "b",
  });
});

test("a runtime that is gone leaves its name free: no code, owner or data of the old one", async () => {
  const answers: Record<string, unknown> = { dump: { config: { id: "alice/a" } } };
  const { object, kv, deleted } = supervisor(answers);
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");

  await object.alarm(); // too early: the runtime is still there
  expect(kv.has("scope")).toBe(true);
  expect(deleted).toEqual([]);

  answers.dump = {};
  await object.alarm();
  expect([...kv.keys()]).toEqual([]);
  expect(deleted).toEqual(["runtime"]);
});
