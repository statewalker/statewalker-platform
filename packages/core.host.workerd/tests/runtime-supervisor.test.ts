// Whose facet a runtime's supervisor runs, over stand-ins for the loader and the facets: recorded
// at the first archive, and the same for good, also once the runtime is deleted. What a facet
// reaches on a real host is devkit.app.node's tests/runtime-supervisor.test.ts.

import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { RUNTIME_VARIABLES, runtimeSupervisor } from "../src/runtime-supervisor.js";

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
  const called: string[] = [];
  const { AppRuntimeDO } = runtimeSupervisor(release);
  const facet = {
    call: async (method: string) => {
      called.push(method);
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
      reload(runtime: string, repository: unknown): void;
      alarm(): Promise<void>;
    }
  )(
    {
      id: { name: "alice/a" },
      storage: {
        sql: { exec: () => ({ toArray: () => [] }) },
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
        abort: (name: string) => {
          called.push("abort");
          started.delete(name);
        },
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
  return { object, kv, loaded, read, deleted, called, settled };
}

test("the first archive records whose facet it is, and no later change names another", async () => {
  const { object, loaded, read, settled } = supervisor({
    resolvedOf: { owner: "bob", archive: "b" },
  });
  await object.call("describe");
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");
  const scope = { runtime: "alice/a", owner: "alice" };
  object.reload("alice/a", { owner: "bob", resolved: { ...resolved, y: { archive: "b" } } });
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

test("a runtime that is gone leaves no code and no data, and its name stays its owner's", async () => {
  const scope = { runtime: "alice/a", owner: "alice" };
  const answers: Record<string, unknown> = {
    dump: { config: { id: "alice/a" } },
    entry: { value: "created" },
    create: "created",
  };
  const { object, kv, loaded, deleted, settled } = supervisor(answers);
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");

  await object.alarm(); // too early: the runtime is still there
  expect(kv.has("repository")).toBe(true);
  expect(deleted).toEqual([]);

  // installed code that asks for more while it is taken away gets nothing
  answers.dump = () => {
    object.reload("alice/a", { owner: "bob", resolved });
    return {};
  };
  await object.alarm();
  expect(deleted).toEqual(["runtime"]);
  expect([...kv]).toEqual([["scope", scope]]);

  // another owner cannot take the name, so nothing that installed code left can act for them
  const creates = (owner: string) => ["token", "alice/a", "create", [{ id: "alice/a", owner }]];
  expect(await object.call("entry", creates("bob"))).toMatchObject({ status: 409 });
  await expect(object.call("create", [{ id: "alice/a", owner: "bob" }])).rejects.toThrow(
    /was another owner's/,
  );
  loaded.length = 0;
  expect(await object.call("entry", creates("alice"))).toEqual({ value: "created" });
  await settled();
  // the host's own code, still answering for its owner only
  expect(loaded).toEqual([{ id: "alice/alice/a/runtime@", scope }]);
});

test("a new runtime under the name waits until the old one is gone", async () => {
  const order: string[] = [];
  let asked = () => {};
  let answer = (_: unknown) => {};
  const dumping = new Promise<void>((done) => {
    asked = done;
  });
  const answers: Record<string, unknown> = {
    dump: () => {
      asked();
      return new Promise((done) => {
        answer = done;
      });
    },
    entry: () => order.push("created"),
  };
  const { object, settled } = supervisor(answers);
  object.reload("alice/a", { owner: "alice", resolved });
  await object.call("describe");
  const closing = object.alarm();
  const creating = object.call("entry", ["token", "alice/a", "create", [{ owner: "alice" }]]);
  // the old runtime is being taken away, and has not said yet that it is gone
  await dumping;
  await settled();
  expect(order).toEqual([]);
  order.push("gone");
  answer({});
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

/** A supervisor whose `install` asks for new code that is refused, or that fits: each in turn as
 * `fits` says. An install answers when its `answer` is called. */
function installing(...fits: boolean[]) {
  const installs: { answer(): void }[] = [];
  const settles = [...fits];
  const its = supervisor({
    describe: "described",
    install: () => {
      const n = installs.length;
      its.object.reload("alice/a", {
        owner: "alice",
        resolved: { ...resolved, [`y${n}`]: { archive: "b" } },
      });
      return new Promise((done) => {
        installs.push({ answer: () => done(`installed ${n}`) });
      });
    },
    settle: () => {
      if (settles.shift() === false) throw new Error("it requires what is not here");
    },
  });
  /** Until so many installs run. */
  const running = (n: number) => vi.waitFor(() => expect(installs).toHaveLength(n));
  return { ...its, installs, running };
}

test("the call that asked for new code gets its refusal, and no call that ends meanwhile", async () => {
  const { object, installs, running } = installing(false);
  const refused = expect(object.call("install", ["y"])).rejects.toThrow("it requires");
  await running(1);
  expect(await object.call("describe")).toBe("described");
  installs[0]?.answer();
  await refused;
});

test("of two installs at once each gets its own result", async () => {
  const { object, installs, running, settled } = installing(false, true);
  const first = expect(object.call("install", ["y"])).rejects.toThrow("it requires");
  await running(1);
  const second = object.call("consent", ["z", "block"]);
  const third = object.call("install", ["z"]);
  await settled();
  // the next one starts once the first has its result
  expect(installs).toHaveLength(1);
  installs[0]?.answer();
  await first;
  await second;
  await running(2);
  installs[1]?.answer();
  expect(await third).toBe("installed 1");
});

/** A supervisor whose `entry` (a command) asks for new code, then answers when told. */
function commanding() {
  let answer = () => {};
  let ran = () => {};
  const asked = new Promise<void>((done) => {
    ran = done;
  });
  const others: (() => void)[] = [];
  const its = supervisor({
    describe: () => new Promise((done) => others.push(() => done("described"))),
    dump: { config: { id: "alice/a" } },
    alarm: undefined,
    entry: () => {
      its.object.reload("alice/a", { owner: "alice", resolved });
      ran();
      return new Promise((done) => {
        answer = () => done("removed");
      });
    },
  });
  return { ...its, asked, others, answer: () => answer() };
}

test("no other call that ends starts the new code while the command that asked for it runs", async () => {
  const { object, loaded, asked, others, answer, settled } = commanding();
  const before = object.call("describe");
  await vi.waitFor(() => expect(others).toHaveLength(1));
  const command = object.call("entry", ["token", "alice/a", "run", []]);
  await asked;
  const after = object.call("describe");
  await vi.waitFor(() => expect(others).toHaveLength(2));

  await object.alarm();
  others[1]?.();
  expect(await after).toBe("described");
  others[0]?.();
  await settled();
  expect(loaded.map((l) => l.id)).toEqual(["runtime@"]);

  answer();
  expect(await command).toBe("removed");
  expect(await before).toBe("described");
  await settled();
  expect(loaded).toHaveLength(2);
});

test("a call that began before the code changed does not bring the old code back", async () => {
  const { object, installs, running, loaded, settled } = installing(true, true);
  const first = object.call("install", ["y"]);
  await running(1);
  installs[0]?.answer();
  await first;
  const second = object.call("install", ["z"]);
  await running(2);
  // it read which code runs, and takes long to name it
  const { subtle } = globalThis.crypto;
  const digest = subtle.digest.bind(subtle);
  const slow = vi.spyOn(subtle, "digest").mockImplementationOnce(async (...args) => {
    await new Promise((done) => setTimeout(done, 30));
    return digest(...args);
  });
  const late = object.call("describe");
  expect(slow).toHaveBeenCalledOnce();
  installs[1]?.answer();
  await Promise.all([second, late]);
  slow.mockRestore();
  await settled();
  // the host's own code, then that of each install
  expect(loaded).toHaveLength(3);
});

test("on a server whose operator did not allow it, no installed code is asked for or started", async () => {
  vi.stubEnv("STATEWALKER_INSTALLS", "");
  try {
    const { object, kv, loaded } = supervisor({ describe: {} });
    await object.call("describe");
    expect(loaded).toHaveLength(1);
    expect(() => object.reload("alice/a", { owner: "alice", resolved })).toThrow(
      /Installing is off/,
    );
    expect(kv.get("scope")).toBeUndefined();
    // it was installed while it was allowed
    kv.set("scope", { runtime: "alice/a", owner: "alice" });
    kv.set("repository", { owner: "alice", resolved });
    await expect(object.call("describe")).rejects.toThrow(/STATEWALKER_INSTALLS=on/);
    expect(loaded).toHaveLength(1);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("the code that goes closes its connections before it is aborted, or is given up on", async () => {
  const { object, called } = supervisor({});
  await object.call("describe");
  object.reload("alice/a", { owner: "alice", resolved });
  await Promise.all([object.call("describe"), object.call("commands")]);
  expect(called.filter((m) => m === "leave")).toHaveLength(1);
  expect(called.indexOf("leave")).toBeLessThan(called.indexOf("abort"));

  const stuck = supervisor({ leave: () => new Promise(() => {}) });
  await stuck.object.call("describe");
  stuck.object.reload("alice/a", { owner: "alice", resolved });
  const answered = stuck.object.call("describe");
  await answered;
  expect(stuck.called).toContain("abort");
});

test("gives the runtime each variable it reads, and not the key that signs tokens", () => {
  const code = readFileSync(
    new URL("../../core.host/src/runtime-cell.ts", import.meta.url),
    "utf8",
  );
  const read = new Set(
    [...code.matchAll(/#env\.([A-Z_]+)/g)]
      .map((m) => m[1] as string)
      .filter((name) => !["ADDRESSES", "FRAGMENT", "PROFILE", "RUNTIME", "STORE"].includes(name)),
  );
  expect(read).toContain("AUTH_OPEN");
  expect([...read].filter((name) => !RUNTIME_VARIABLES.includes(name))).toEqual([]);
  expect(RUNTIME_VARIABLES).not.toContain("AUTH_SECRET_KEY");
});
