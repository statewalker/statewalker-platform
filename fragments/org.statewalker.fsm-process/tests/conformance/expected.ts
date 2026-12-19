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
      "The fragment's server half runs process code without a step budget (statewalker-fsm#115, " +
      "statewalker-platform#447): " +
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
      "An engine race (statewalker-fsm#476): in the replay mode, the " +
      "replay check restores the run while the cancel's checkpoint is being written, and reads a " +
      "head commit whose tree does not read back yet. It shows on a store whose calls yield (the " +
      "instance's `sqlite` storage); an in-memory store hides it.",
  },
  {
    scenarios: /^files: an upload over the request's limit is cut off and refused$/,
    hosts: ["workerd"],
    outcome: "fails",
    error: /liar\.txt is longer than the 4 bytes declared/,
    reason:
      "The instance's `sqlite` storage (@statewalker/webrun-files-sqlite, webrun-files#84) compresses what it " +
      "writes through the runtime's CompressionStream; on workerd, an error the written content " +
      "throws crosses that native stream as a copy (its name, code and message, but no longer its " +
      "class), so the engine's upload check (`instanceof FileTransferError`) sees another error " +
      "than the refusal `size-mismatch` it threw.",
  },
  {
    scenarios:
      /^explorer: navigation actions carry no base, so the engine's refreshes never refuse them$/,
    hosts: CONFORMANCE_HOSTS,
    outcome: "fails",
    error: /based: \{\s*"accepted": true/,
    reason:
      "The vendored engine's scenario still checks that an action based on an older version is " +
      "refused stale; since statewalker/webrun-views#30 only a versioned change refuses it, so " +
      "the action is accepted. statewalker/statewalker-fsm#487 drops that check: take this off " +
      "the list when the engine is vendored past it.",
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
