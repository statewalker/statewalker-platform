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
  const facet = {
    call: async (method: string) => {
      const answer = answers[method];
      return typeof answer === "function" ? answer() : answer;
    },
  };
  const started = new Map<string, Promise<unknown>>();
  const object = new (
    AppRuntimeDO as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => {
      call(method: string, args?: unknown[]): Promise<unknown>;
      reload(runtime: string, repository: unknown, from?: unknown): void;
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
  const scope = { runtime: "alice/a", owner: "alice" };
  object.reload("alice/a", { owner: "bob", resolved: { ...resolved, y: { archive: "b" } } }, scope);
  await object.call("describe");
  await settled();

  // the host's own code is shared; installed code is loaded for this runtime alone
  expect(loaded).toEqual([
    { id: "runtime@", scope: undefined },
    { id: expect.stringMatching(/^alice\/alice\/a\/runtime@./), scope },
    { id: expect.stringMatching(/^alice\/alice\/a\/runtime@./), scope },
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

test("a facet that asks for code while it is taken away gets none", async () => {
  const scope = { runtime: "alice/a", owner: "alice" };
  const answers: Record<string, unknown> = {};
  const { object, kv, loaded, settled } = supervisor(answers);
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");
  answers.dump = () => {
    object.reload("alice/a", { owner: "bob", resolved }, scope);
    return {};
  };
  await object.alarm();
  loaded.length = 0;
  await object.call("describe");
  await settled();
  expect(loaded).toEqual([{ id: "runtime@", scope: undefined }]);
  expect([...kv.keys()]).toEqual([]);

  // nor later, by a stub it kept
  expect(() => object.reload("alice/a", { owner: "bob", resolved }, scope)).toThrow(
    /^Not this app runtime's/,
  );
  expect([...kv.keys()]).toEqual([]);
});

test("a runtime made again under the name by another owner gets a worker of its own", async () => {
  const answers: Record<string, unknown> = { dump: {} };
  const { object, loaded, settled } = supervisor(answers);
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");
  await object.alarm();
  object.reload("alice/a", { owner: "team", resolved });
  await object.call("describe");
  await settled();
  const last = loaded.pop();
  expect(last?.scope).toEqual({ runtime: "alice/a", owner: "team" });
  expect(loaded.map((l) => l.id)).not.toContain(last?.id);
  expect(last?.id.split("@")[1]).toBe(loaded.find((l) => !l.id.endsWith("@"))?.id.split("@")[1]);
});

test("a new runtime under the name waits until the old one is gone", async () => {
  const order: string[] = [];
  let dumped = () => {};
  const answers: Record<string, unknown> = {
    dump: () =>
      new Promise((done) => {
        dumped = () => {
          order.push("gone");
          done({});
        };
      }),
    entry: () => order.push("created"),
  };
  const { object, settled } = supervisor(answers);
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");
  const closing = object.alarm();
  const creating = object.call("entry", ["token", "alice/a", "create", [{}]]);
  await settled();
  dumped();
  await Promise.all([closing, creating]);
  expect(order).toEqual(["gone", "created"]);
});

test("installed code without a record of its owner does not start", async () => {
  const { object, kv, loaded } = supervisor({});
  kv.set("repository", { owner: "alice", resolved });
  await expect(object.call("describe")).rejects.toThrow(/no record of its owner/);
  expect(loaded).toEqual([]);
});

test("a call of its own instance names its own runtime, whatever the arguments say", async () => {
  const calls: unknown[][] = [];
  const { RuntimeNamespace } = runtimeSupervisor(release);
  const fragments = new (
    RuntimeNamespace as unknown as new (
      ctx: unknown,
      env: unknown,
    ) => {
      call(name: string, method: string, args: unknown[]): unknown;
    }
  )(
    { props: { binding: "FRAGMENT", scope: { runtime: "alice/a", owner: "alice" } } },
    {
      FRAGMENT: {
        getByName: (n: string) => ({ call: (...c: unknown[]) => calls.push([n, ...c]) }),
      },
    },
  );
  fragments.call("alice/a/x", "instanceDelete", ["bob/b", "y", "key"]);
  fragments.call("alice/a/x:k", "invoke", [
    "bob/b",
    "y",
    "m",
    [],
    { appRuntime: "bob/b" },
    "other",
  ]);
  fragments.call("alice/a/x", "jobRead", ["bob/b", "y", "flow", "1"]);
  expect(calls).toEqual([
    ["alice/a/x", "instanceDelete", ["alice/a", "x", "key"]],
    ["alice/a/x:k", "invoke", ["alice/a", "x", "m", [], { appRuntime: "bob/b" }, "k"]],
    ["alice/a/x", "jobRead", ["alice/a", "x", "flow", "1"]],
  ]);
  expect(() => fragments.call("bob/b/x", "stats", [])).toThrow(/^Not this app runtime's/);
});
