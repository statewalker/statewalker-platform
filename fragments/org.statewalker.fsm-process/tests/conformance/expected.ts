// The scenarios that cannot pass on a host, each with its reason (statewalker/statewalker-root#790).
// A scenario not listed must pass. A listed one that `fails` must fail with its error there: a
// host that starts passing it fails the run too, so this list stays true. One that `may fail`
// (a race in the engine, timing-dependent) passes or fails with its error. The fragment's README
// lists the same.

/** The hosts of the CI matrix the conformance run covers. */
export const CONFORMANCE_HOSTS = ["node", "workerd", "cellb", "bun", "browser"] as const;
export type ConformanceHost = (typeof CONFORMANCE_HOSTS)[number];

export type Mode = "plain" | "replay";

export interface ExpectedFailure {
  /** The scenarios it covers, by name. */
  scenarios: RegExp;
  /** The hosts it fails on. */
  hosts: readonly ConformanceHost[];
  /** The modes it fails in (default both). */
  modes?: readonly Mode[];
  /** Whether it always fails there, or only may (a race). */
  outcome: "fails" | "may fail";
  /** The error it fails with. */
  error: RegExp;
  /** Why it cannot pass there. */
  reason: string;
}

export const EXPECTED: readonly ExpectedFailure[] = [
  {
    scenarios: /^budgets: /,
    hosts: CONFORMANCE_HOSTS,
    outcome: "fails",
    error: /no isolating loader/,
    reason:
      "The fragment's server half runs process code without a step budget (statewalker-fsm#115): " +
      "it gives no isolating loader (`ScenarioHost.budgetLoader`). Neither do the hosts: workerd's " +
      "open-source server and CellB enforce no Worker's CPU limits, and a browser measures no CPU " +
      "time.",
  },
  {
    scenarios: /^cancel: past the grace period, the run is terminated$/,
    hosts: CONFORMANCE_HOSTS,
    modes: ["replay"],
    outcome: "may fail",
    error: /run r1 has layout undefined/,
    reason:
      "An engine race (statewalker-fsm, filed from statewalker-root#790): in the replay mode, the " +
      "replay check restores the run while the cancel's checkpoint is being written, and reads a " +
      "head commit whose tree does not read back yet. It shows on a store whose calls yield (the " +
      "instance's `sqlite` storage); an in-memory store hides it.",
  },
];

/** The expected failure of `scenario` on `host`, if it is listed. */
export function expectedFailure(
  host: ConformanceHost,
  scenario: string,
  mode: Mode,
): ExpectedFailure | undefined {
  return EXPECTED.find(
    (e) =>
      e.hosts.includes(host) &&
      (e.modes ?? ["plain", "replay"]).includes(mode) &&
      e.scenarios.test(scenario),
  );
}

/** What one run of a scenario came to, against the list: `ok` when it is as listed. */
export function judge(
  expected: ExpectedFailure | undefined,
  error: string | undefined,
): { ok: boolean; why?: string } {
  if (!expected) return error ? { ok: false, why: `failed: ${error}` } : { ok: true };
  if (error === undefined)
    return expected.outcome === "may fail"
      ? { ok: true }
      : { ok: false, why: "passed, but it is listed as failing: take it off the list" };
  return expected.error.test(error)
    ? { ok: true }
    : { ok: false, why: `failed otherwise than listed: ${error}` };
}
