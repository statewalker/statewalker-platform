// The engine's conformance scenarios against the fragment's server half on a host of the platform
// (statewalker/statewalker-root#790), in the CI matrix (.github/workflows/ci.yml, job
// `fsm-conformance`):
//
//   node tests/conformance/run.ts node|workerd|cellb|bun|browser
//
// The test application (build.ts) runs on the host through @statewalker/devkit.app-shell.node/
// hosts; its runtime's command `run` runs each scenario in the fragment instance there (suite.ts).
// The build's bundler is this process's esbuild over HTTP (bundler.ts). Fails when a scenario is
// not as expected.ts lists it. `CONFORMANCE_ONLY=<regex>` runs only the scenarios it matches.

import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import { conformanceApp } from "./application.ts";
import { app } from "./build.ts";
import { serveBundler } from "./bundler.ts";
import { CONFORMANCE_HOSTS, type ConformanceHost } from "./expected.ts";
import { runSuite } from "./suite.ts";

const RT = "alice/conformance";

const host = process.argv[2] as ConformanceHost;
if (!CONFORMANCE_HOSTS.includes(host) || !(HOSTS as readonly string[]).includes(host))
  throw new Error(`Unknown host "${host}": ${CONFORMANCE_HOSTS.join(", ")}`);

const bundler = await serveBundler();
let problems: string[] = [];
try {
  await runOnHost(app, host as Host, async (run) => {
    console.log(`\nThe FSM process engine's conformance scenarios on ${host} (#790)`);
    await run.api("runtime", RT, "create", {
      id: RT,
      owner: "alice",
      application: conformanceApp.id,
    });
    const report = await runSuite(
      (command, args = {}) => run.api("runtime", RT, "run", command.id, args),
      host,
      bundler.url,
      console.log,
      process.env.CONFORMANCE_ONLY ? new RegExp(process.env.CONFORMANCE_ONLY) : undefined,
    );
    console.log(
      `\n${report.passed} passed, ${report.listed.length} failed as listed, ` +
        `${report.problems.length} not as listed (${Math.round(report.ms / 1000)} s)`,
    );
    // each reason once, with the scenario runs it covers
    const byReason = new Map<string, string[]>();
    for (const { run, reason } of report.listed)
      byReason.set(reason, [...(byReason.get(reason) ?? []), run]);
    for (const [reason, runs] of byReason) {
      console.log(`\n   Listed (${runs.length}): ${reason}`);
      for (const run of runs) console.log(`     - ${run}`);
    }
    problems = report.problems;
  });
} finally {
  await bundler.close();
}
if (problems.length) {
  console.log("\nNot as listed (tests/conformance/expected.ts):");
  for (const line of problems) console.log(`   ${line}`);
  process.exit(1);
}
console.log("\nOK: every scenario as listed");
process.exit(0);
