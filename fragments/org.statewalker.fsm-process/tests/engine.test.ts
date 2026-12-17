// The engine's acts by the caller's level on the app runtime (moved from the app's
// fsm-process test with the fragment, statewalker-root#759).

import { expect, test } from "vitest";
import { type Act, levelPolicy, standInEngine } from "../src/engine.js";

test("levels map onto the engine's acts: read reads, write starts and cancels its own, admin all", async () => {
  const policy = levelPolicy({ alice: "admin", bob: "write", carol: "read" });
  const person = (id: string) => ({ kind: "person" as const, id });
  const owned = { run: "r1", owner: "bob" };
  const can = (who: string, act: Act, target: { process?: string; run?: string; owner?: string }) =>
    policy.can(person(who), act, target);
  expect(can("carol", "run.read", owned)).toBe(true);
  expect(can("carol", "process.start", { process: "review" })).toBe(false);
  expect(can("carol", "run.cancel", owned)).toBe(false);
  expect(can("bob", "process.start", { process: "review" })).toBe(true);
  expect(can("bob", "run.answer", owned)).toBe(true);
  expect(can("bob", "run.cancel", owned)).toBe(true);
  expect(can("bob", "run.cancel", { run: "r2", owner: "alice" })).toBe(false);
  expect(can("bob", "run.terminate", owned)).toBe(false);
  expect(can("bob", "process.publish", {})).toBe(false);
  for (const act of ["process.publish", "run.debug", "run.terminate", "run.cancel"] as Act[])
    expect(can("alice", act, { run: "r1", owner: "bob" }), act).toBe(true);
  expect(can("dave", "run.read", owned)).toBe(false);
});

/** The stand-in engine over an in-memory kv, for `levels`. */
function engineOf(levels: Record<string, "read" | "write" | "admin">) {
  const store = new Map<string, unknown>();
  const kv = {
    get: <T>(key: string) => store.get(key) as T | undefined,
    put: (key: string, value: unknown) => void store.set(key, structuredClone(value)),
    delete: (key: string) => void store.delete(key),
    list: (prefix = "") => [...store].filter(([k]) => k.startsWith(prefix)),
  };
  let t = 0;
  return standInEngine(kv, levelPolicy(levels), () => ++t);
}
const person = (id: string) => ({ kind: "person" as const, id });

test("a process names its required parameters, and a start without one is refused", () => {
  const engine = engineOf({ bob: "write" });
  const review = engine.processes(person("bob")).find((p) => p.name === "review");
  expect(review).toMatchObject({ parameters: ["title"], required: ["title"] });
  expect(() => engine.start(person("bob"), "review", {})).toThrow(/title/);
  expect(() => engine.start(person("bob"), "review", { title: "  " })).toThrow(/title/);
  expect(engine.runs(person("bob"))).toEqual([]);
  expect(engine.start(person("bob"), "review", { title: "Q4" })).toMatchObject({
    status: "running",
  });
  // greet's name is optional
  expect(engine.start(person("bob"), "greet", {}).status).toBe("completed");
});

test("a request answered or declined with a reason ends the run; an ended run has none", () => {
  const engine = engineOf({ bob: "write" });
  const a = engine.start(person("bob"), "review", { title: "Q4" });
  expect(engine.answer(person("bob"), a.run, "approved", true)).toMatchObject({
    status: "completed",
    live: false,
  });
  expect(engine.run(person("bob"), a.run).requests).toEqual([]);
  expect(() => engine.answer(person("bob"), a.run, "approved", true)).toThrow(/No request/);

  const b = engine.start(person("bob"), "review", { title: "Q1" });
  expect(() => engine.decline(person("bob"), b.run, "approved", " ")).toThrow(/reason/);
  expect(engine.decline(person("bob"), b.run, "approved", "Not mine")).toMatchObject({
    status: "completed",
  });
  expect(engine.run(person("bob"), b.run).run).toMatchObject({ live: false });
});

test("terminate is an owner's (admin) act: a writer may not, even on its own run", () => {
  const engine = engineOf({ alice: "admin", bob: "write" });
  const run = engine.start(person("bob"), "review", { title: "Q4" });
  expect(() => engine.terminate(person("bob"), run.run)).toThrow(/run.terminate/);
  expect(engine.terminate(person("alice"), run.run)).toMatchObject({
    status: "terminated",
    live: false,
  });
  expect(engine.run(person("bob"), run.run).requests).toEqual([]);
  // an ended run stays as it ended
  expect(engine.terminate(person("alice"), run.run).status).toBe("terminated");
  expect(engine.cancel(person("bob"), run.run).status).toBe("terminated");
});
