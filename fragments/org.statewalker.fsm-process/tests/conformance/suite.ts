// The conformance run on one host (statewalker/statewalker-root#790): every scenario of the
// instance's suite, then each one marked `replay` in the replay-everything mode, each through the
// test application's command `run`, judged against the list of expected failures
// (expected.ts). The Node test (../conformance.test.ts) runs the same on the in-process host.

import { scenarios } from "@statewalker/fsm.process/conformance";
import { ListScenarios, RunScenario, type ScenarioInfo, type ScenarioRun } from "./api.ts";
import { type ConformanceHost, expectedFailure, judge, type Mode } from "./expected.ts";

/** Runs a command of the test application's runtime; rejects with its error. */
export type Run = (command: { id: string }, args?: object) => Promise<unknown>;

export interface SuiteReport {
  /** Scenario runs as listed: passed, or failed as expected. */
  passed: number;
  /** Scenario runs that failed as listed (`name (mode)`), with the reason listed. */
  listed: { run: string; reason: string }[];
  /** Scenario runs that are not as listed (`name (mode): why`). */
  problems: string[];
  ms: number;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function runSuite(
  run: Run,
  host: ConformanceHost,
  bundler: string,
  log: (line: string) => void = console.log,
  only?: RegExp,
): Promise<SuiteReport> {
  const start = Date.now();
  const listed = (await run(ListScenarios)) as ScenarioInfo[];
  const names = listed.map((s) => s.name);
  const known = scenarios.map((s) => s.name);
  if (names.join("\n") !== known.join("\n"))
    throw new Error(`The instance's suite is not the engine's: ${names.length} of ${known.length}`);
  const report: SuiteReport = { passed: 0, listed: [], problems: [], ms: 0 };
  for (const mode of ["plain", "replay"] as Mode[]) {
    const runs = listed.filter(
      (s) => (mode === "plain" || s.replay) && (!only || only.test(s.name)),
    );
    log(
      `\n${mode === "plain" ? "Every scenario" : "In the replay-everything mode"} (${runs.length})`,
    );
    for (const { name } of runs) {
      const expected = expectedFailure(host, name, mode);
      let error: string | undefined;
      let ms = 0;
      try {
        ({ ms } = (await run(RunScenario, {
          scenario: name,
          replay: mode === "replay",
          bundler,
        })) as ScenarioRun);
      } catch (e) {
        error = errorText(e);
      }
      const verdict = judge(expected, error);
      if (!verdict.ok) {
        report.problems.push(`${name} (${mode}): ${verdict.why}`);
        log(`   ✗ ${name}: ${verdict.why}`);
      } else if (error) {
        report.listed.push({ run: `${name} (${mode})`, reason: expected?.reason ?? "" });
        log(`   - ${name}: fails as listed`);
      } else {
        report.passed++;
        log(`   ✓ ${name} (${ms} ms)`);
      }
    }
  }
  report.ms = Date.now() - start;
  return report;
}
