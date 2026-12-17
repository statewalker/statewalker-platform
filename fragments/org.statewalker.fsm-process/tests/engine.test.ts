// The engine's acts by the caller's level on the app runtime (moved from the app's
// fsm-process test with the fragment, statewalker-root#759).

import { expect, test } from "vitest";
import { type Act, levelPolicy } from "../src/engine.js";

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
