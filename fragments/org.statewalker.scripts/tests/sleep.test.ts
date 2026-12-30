// A project's runs after its instance slept. In a file of its own: on workerd an instance that builds
// with an esbuild another instance loaded in the same isolate is not put to sleep, whatever it
// builds, and each test file has an isolate of its own.

import { testHost } from "@statewalker/core.host.node/testing";
import { expect, test } from "vitest";
import { start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

inWorkerd("runs and their logs are there after a sleep, the last first", async () => {
  const { app, make, on } = await start({
    "count.ts": 'export default (n: number) => { console.warn("n is", n); return { n }; };\n',
  });
  await make();
  const first = await on.runScript({ file: "count.ts", input: 1 });
  const second = await on.runScript({ file: "count.ts", input: 2 });
  const schedule = await on.setSchedule({ file: "count.ts", every: "1 hour" });
  await app.sleep();
  expect((await on.listScripts({})).schedules).toEqual([schedule]);
  const { runs } = await on.listRuns({ file: "count.ts" });
  expect(runs.map((r) => r.id)).toEqual([second.id, first.id]);
  expect(await on.readRun({ run: first.id })).toEqual(first);
  expect(first).toMatchObject({ answer: '{"n":1}', log: [{ level: "warn", text: "n is 1" }] });
  // and it still runs
  expect(await on.runScript({ file: "count.ts", input: 3 })).toMatchObject({ state: "ok" });
});
