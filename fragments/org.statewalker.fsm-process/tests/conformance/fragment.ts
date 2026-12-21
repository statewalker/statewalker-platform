// The conformance test fragment (statewalker/statewalker-root#790): its server half runs one of
// the engine's conformance scenarios (`@statewalker/fsm.process/conformance`) in its instance, on
// the fragment's own ports there (src/ports.ts): each run store the engine's files in the
// instance's `sqlite` storage, under a root of its own; the process loader the instance's (the
// host's Worker Loader where it has one, else `import()`). The build's bundler is the test
// runner's esbuild over HTTP (bundler.ts): no host but Node has a native one, and the scenarios
// build their own libraries. Only the test application has it: the fragment ships without it.

import {
  adapter,
  adapterToken,
  command,
  defineFragment,
  defineServer,
  fail,
  type Remote,
  type ServerContext,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { type Bundler, CI_SCALE, filesRunStore } from "@statewalker/fsm.process";
import { runScenario, type ScenarioHost, scenarios } from "@statewalker/fsm.process/conformance";
import { instanceFiles, instanceLoader } from "../../src/ports.ts";
import { ID, ListScenarios, RunScenario, type ScenarioRun } from "./api.ts";

/** The test runner's bundler (bundler.ts `serveBundler`) at `url`. */
export function httpBundler(url: string): Bundler {
  return async (input) => {
    const response = await fetch(url, { method: "POST", body: JSON.stringify(input) });
    if (response.ok) return response.text();
    const { message, problems } = (await response.json()) as {
      message: string;
      problems?: unknown;
    };
    throw Object.assign(new Error(message), { problems });
  };
}

/** What the instance stores: the count of the run stores made, each in a root of its own, across
 * the instance's sleeps. */
const state = { stores: s.integer({ default: 0 }) };

/** What the scenarios are given in this instance. */
function scenarioHost(ctx: ServerContext<typeof state>, bundler: string): ScenarioHost {
  return {
    bundler: httpBundler(bundler),
    async runStore() {
      const n = ctx.state.get("stores") + 1;
      ctx.state.put("stores", n);
      return filesRunStore(await instanceFiles(ctx, `conformance/${n}`));
    },
    loader: (bundles) => instanceLoader(ctx, async (hash) => bundles.get(hash)),
    scale: CI_SCALE,
  };
}

const server = defineServer(
  {
    scenarios: () => scenarios.map((s) => ({ name: s.name, replay: s.replay === true })),
    async run(ctx, name: string, replay: boolean, bundler: string): Promise<ScenarioRun> {
      const scenario = scenarios.find((s) => s.name === name);
      if (!scenario) throw new Error(`No scenario "${name}"`);
      if (replay && !scenario.replay) throw new Error(`"${name}" does not run in the replay mode`);
      const start = Date.now();
      await runScenario(scenario, scenarioHost(ctx, bundler), { replay });
      return { scenario: name, replay, ms: Date.now() - start };
    },
  },
  { state },
);

/** The fragment's gateway to its server part. */
const Scenarios = adapterToken<Remote<typeof server>>(`${ID}/scenarios`);

export default defineFragment({
  id: ID,
  version: "0.0.0",
  title: "FSM process conformance",
  // the host's Worker Loader, where it has one: the processes' code runs in Workers of its own
  bindings: { loader: true },
  server,
  contributes: () => [
    adapter<Remote<typeof server>, typeof server>(Scenarios, ({ server }) => ({
      scenarios: () => server.scenarios(),
      run: (name, replay, bundler) => server.run(name, replay, bundler),
    })),
    command(ListScenarios, async (ctx) => ctx.get(Scenarios).scenarios()),
    command(RunScenario, async (ctx, { scenario, replay, bundler }) =>
      ctx
        .get(Scenarios)
        .run(String(scenario), replay === true, String(bundler))
        // the scenario's own error, as the suite judges it (expected.ts)
        .catch((e: Error) => fail(RunScenario, "failed", { message: String(e?.message ?? e) })),
    ),
  ],
});
