// Keyed fragment instances on workerd (statewalker/statewalker-root#954): a test application's
// Worker (tests/fixtures/entry-keyed.ts, bundled by Rolldown as the platform's builds do) under
// real `workerd serve`, driven through the edge. Each keyed instance keeps its own storage across a
// restart of workerd (every object evicted), instances reach each other, the main one lists their
// keys, and a keyed instance's alarm fires for its key.

import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { keyedApp, keyedTokens as t } from "./fixtures/keyed-catalog.js";
import { type WorkerdRun, workerdRun } from "./fixtures/workerd-run.js";

let w: WorkerdRun;
beforeAll(async () => {
  w = await workerdRun("keyed", join(import.meta.dirname, "fixtures", "entry-keyed.ts"));
  await w.start();
}, 120_000);
afterAll(() => w?.stop());

const RT = "alice/keyed";
const call = (method: string, ...args: unknown[]) => w.call(RT, method, ...args);
const run = (c: { id: string }, args: object) => call("run", c.id, args);

test("on workerd: keyed instances keep their own storage, reach each other and fire their alarms", async () => {
  await call("create", { id: RT, owner: "alice", application: keyedApp.id });
  expect(await run(t.Put, { name: "item", value: "main" })).toBeNull();
  expect(await run(t.Put, { key: "a", name: "item", value: "A" })).toBe("a");
  await run(t.Relay, { key: "a", target: "b", name: "item", value: "B" });
  await run(t.Relay, { key: "b", target: null, name: "from-b", value: 1 });
  const at = Date.now() + 1_500;
  await run(t.Arm, { key: "b", at });

  // every object evicted: what each keeps is its own
  await w.stop();
  await w.start();
  expect(await run(t.Get, { name: "item" })).toBe("main");
  expect(await run(t.Get, { key: "a", name: "item" })).toBe("A");
  expect(await run(t.Get, { key: "b", name: "item" })).toBe("B");
  expect(await run(t.Get, { name: "from-b" })).toBe(1);
  expect(await run(t.Keys, { key: "a" })).toEqual(["a", "b"]);

  for (let i = 0; i < 100 && (await run(t.Get, { key: "b", name: "fired" })) === null; i++)
    await new Promise((r) => setTimeout(r, 100));
  expect(await run(t.Get, { key: "b", name: "fired" })).toBe("b");
  expect(await run(t.Get, { name: "fired" })).toBeNull();
}, 60_000);
