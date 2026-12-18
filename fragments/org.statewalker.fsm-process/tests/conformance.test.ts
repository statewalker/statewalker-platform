// The engine's conformance scenarios (`@statewalker/fsm.process/conformance`) against the
// fragment's server half, on the Node host in this process (statewalker/statewalker-root#790):
// each scenario runs in the conformance test application's fragment instance, on the ports the
// fragment's engine runs on there (its run store on the instance's `sqlite` storage, its process
// loader), called through the runtime's command API at the edge. Every scenario passes, or is
// listed with its reason (tests/conformance/expected.ts); each scenario marked `replay` runs once
// more in the replay-everything mode. The other hosts run the same through
// `node tests/conformance/run.ts <host>` (the CI matrix).

import { testApplication } from "@statewalker/core.host.node/testing";
import { scenarios } from "@statewalker/fsm.process/conformance";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ListScenarios, RunScenario } from "./conformance/api.ts";
import { type BundlerServer, serveBundler } from "./conformance/bundler.ts";
import { expectedFailure, judge } from "./conformance/expected.ts";
import conformance from "./conformance/fragment.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are JSON
type Json = any;

let bundler: BundlerServer;
let app: Awaited<ReturnType<typeof testApplication>>;
let run: (command: { id: string }, args?: object) => Promise<Json>;

beforeAll(async () => {
  bundler = await serveBundler();
  app = await testApplication([conformance], { owner: "alice" });
  run = app.run as typeof run;
});

afterAll(async () => {
  await bundler?.close();
});

test("the instance lists the engine's scenarios, each marked replay or not", async () => {
  const listed = (await run(ListScenarios)) as { name: string; replay: boolean }[];
  expect(listed.map((s) => s.name)).toEqual(scenarios.map((s) => s.name));
  expect(listed.filter((s) => s.replay).length).toBe(scenarios.filter((s) => s.replay).length);
});

test("an unknown scenario is refused, with its name", async () => {
  await expect(run(RunScenario, { scenario: "no such scenario", bundler: "" })).rejects.toThrow(
    /No scenario "no such scenario"/,
  );
});

for (const mode of ["plain", "replay"] as const) {
  for (const scenario of scenarios.filter((s) => mode === "plain" || s.replay)) {
    const expected = expectedFailure("node", scenario.name, mode);
    test(`${mode}: ${scenario.name}`, async () => {
      const error = await run(RunScenario, {
        scenario: scenario.name,
        replay: mode === "replay",
        bundler: bundler.url,
      }).then(
        (ran) => {
          expect(ran).toMatchObject({ scenario: scenario.name, replay: mode === "replay" });
          return undefined;
        },
        (e) => String(e),
      );
      expect(judge(expected, error)).toEqual({ ok: true });
    }, 60_000);
  }
}
