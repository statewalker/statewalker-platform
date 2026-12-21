// The alarm port of runtimeWorker (statewalker/statewalker-root#995) on workerd: with `alarms`
// given, an object's alarm goes to that port instead of its own storage, for a fragment instance
// (keyed or not) and for the app runtime, and the port's alarm runs the object's alarm. A facet's
// supervisor uses this, since a facet cannot set alarms (the prototype statewalker-platform#500).

import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { RUNTIME_DURABLE_OBJECTS } from "../src/index.js";
import { KEYED, keyedApp, keyedTokens as t } from "./fixtures/keyed-catalog.js";
import { type WorkerdRun, workerdRun } from "./fixtures/workerd-run.js";

let w: WorkerdRun;
beforeAll(async () => {
  w = await workerdRun("alarm-port", join(import.meta.dirname, "fixtures", "entry-alarm-port.ts"), [
    ...RUNTIME_DURABLE_OBJECTS,
    { binding: "HOLDER", className: "AlarmHolder" },
  ]);
  await w.start();
}, 120_000);
afterAll(() => w?.stop());

const RT = "alice/alarm-port";
const call = (method: string, ...args: unknown[]) => w.call(RT, method, ...args);
const run = (c: { id: string }, args: object) => call("run", c.id, args);
const holder = async (name: string) =>
  (await fetch(`${w.base}/test/alarm?name=${encodeURIComponent(name)}`)).json();

test("an instance's alarm goes to the port, and the port's alarm runs it", async () => {
  await call("create", { id: RT, owner: "alice", application: keyedApp.id });
  const at = Date.now() + 1_000;
  await run(t.Arm, { key: "b", at });
  const name = `${RT}/${KEYED}:b`;
  expect(await holder(name)).toEqual({ binding: "FRAGMENT", name, at });
  for (let i = 0; i < 100 && (await run(t.Get, { key: "b", name: "fired" })) === null; i++)
    await new Promise((r) => setTimeout(r, 100));
  expect(await run(t.Get, { key: "b", name: "fired" })).toBe("b");
  // the main instance set none
  expect(await holder(`${RT}/${KEYED}`)).toBeNull();
}, 60_000);

test("the app runtime's alarm (a removed runtime's window) goes to the port", async () => {
  await call("removeRuntime");
  const r = (await holder(RT)) as { binding: string; name: string; at: number };
  expect(r.binding).toBe("RUNTIME");
  expect(r.name).toBe(RT);
  expect(r.at).toBeGreaterThan(Date.now());
  await call("restoreRuntime");
  expect(await holder(RT)).toEqual({ binding: "RUNTIME", name: RT, deleted: true });
}, 60_000);
