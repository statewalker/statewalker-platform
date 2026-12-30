// Versions and ranges of versions (https://semver.org, npm's ranges), for what is released apart:
// fragments and applications from repositories, and the platform they run on.

interface Version {
  numbers: [number, number, number];
  /** Of a pre-release ("beta.1"). */
  pre: string[];
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parse(text: string): Version | undefined {
  const [, major, minor, patch, pre] = VERSION.exec(text) ?? [];
  if (major === undefined) return undefined;
  return {
    numbers: [Number(major), Number(minor), Number(patch)],
    pre: pre ? pre.split(".") : [],
  };
}

/** Whether `version` is one ("1.4.0", "1.5.0-beta.1"). */
export const isVersion = (version: string) => !!parse(version);

/** Whether `version` is a pre-release ("1.5.0-beta.1"). */
export const isPrerelease = (version: string) => !!parse(version)?.pre.length;

const NUMBER = /^\d+$/;
function compareParts(x: string[], y: string[]): number {
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [s, t] = [x[i], y[i]];
    if (s === undefined) return -1;
    if (t === undefined) return 1;
    if (s === t) continue;
    if (NUMBER.test(s) && NUMBER.test(t)) return Math.sign(Number(s) - Number(t));
    if (NUMBER.test(s)) return -1;
    if (NUMBER.test(t)) return 1;
    return s < t ? -1 : 1;
  }
  return 0;
}

/** Compares two versions by semver's precedence: the numbers part by part ("1.10.0" after
 * "1.9.0"), a pre-release before its release ("1.0.0-beta.1" before "1.0.0"), build metadata
 * ("+build") ignored. */
export function compareReleases(a: string, b: string): number {
  const split = (v: string) => {
    const core = v.split("+")[0] ?? "";
    const dash = core.indexOf("-");
    return dash < 0 ? [core, ""] : [core.slice(0, dash), core.slice(dash + 1)];
  };
  const [ca = "", pa = ""] = split(a);
  const [cb = "", pb = ""] = split(b);
  const core = compareParts(ca.split("."), cb.split("."));
  if (core || pa === pb) return core;
  if (!pa) return 1;
  if (!pb) return -1;
  return compareParts(pa.split("."), pb.split("."));
}

type Test = (version: string) => boolean;
const PARTIAL =
  /^(\^|~|>=|<=|>|<|=)?\s*v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const between = (from: string, below: string): Test => {
  // a pre-release of the first version left out is left out too: 2.0.0-beta.1 is not in ^1.4.0
  const end = `${below}-0`;
  return (v) => compareReleases(v, from) >= 0 && compareReleases(v, end) < 0;
};

/** One comparator: "^1.4.0", "~1.4", ">=1.2.0", "1.x". */
function comparator(text: string): Test | undefined {
  const [, sign = "", ...rest] = PARTIAL.exec(text) ?? [];
  const pre = rest[3] ?? "";
  const numbers: number[] = [];
  for (const part of rest.slice(0, 3)) {
    if (part === undefined || !NUMBER.test(part)) break;
    numbers.push(Number(part));
  }
  if (!PARTIAL.test(text)) return undefined;
  const [major, minor, patch] = numbers;
  if (major === undefined) return sign === "<" || sign === ">" ? () => false : () => true;
  const from = `${major}.${minor ?? 0}.${patch ?? 0}${pre}`;
  const nextMajor = `${major + 1}.0.0`;
  const nextMinor = `${major}.${(minor ?? 0) + 1}.0`;
  /** The first version after all those the partial one stands for. */
  const after = minor === undefined ? nextMajor : nextMinor;
  const whole = patch !== undefined;
  if (sign === "^") {
    if (major > 0 || minor === undefined) return between(from, nextMajor);
    if (minor > 0 || !whole) return between(from, nextMinor);
    return between(from, `0.0.${patch + 1}`);
  }
  if (sign === "~") return between(from, after);
  if (sign === ">=") return (v) => compareReleases(v, from) >= 0;
  if (sign === "<") return (v) => compareReleases(v, whole ? from : `${from}-0`) < 0;
  if (sign === ">")
    return whole ? (v) => compareReleases(v, from) > 0 : (v) => compareReleases(v, after) >= 0;
  if (sign === "<=")
    return whole
      ? (v) => compareReleases(v, from) <= 0
      : (v) => compareReleases(v, `${after}-0`) < 0;
  return whole ? (v) => compareReleases(v, from) === 0 : between(from, after);
}

/** The test `range` makes, or undefined when it is none: comparators that all hold, alternatives
 * between `||`. */
function testOf(range: string): Test | undefined {
  const sets: Test[][] = [];
  for (const set of range.split("||")) {
    const hyphen = /^\s*(\S+)\s+-\s+(\S+)\s*$/.exec(set);
    const words = hyphen
      ? [`>=${hyphen[1]}`, `<=${hyphen[2]}`]
      : set
          .trim()
          .replace(/(\^|~|>=|<=|>|<|=)\s+/g, "$1")
          .split(/\s+/);
    const tests = words.map((w) => comparator(w || "*"));
    if (tests.some((t) => !t)) return undefined;
    sets.push(tests as Test[]);
  }
  return (v) => sets.some((tests) => tests.every((t) => t(v)));
}

/** Whether `range` can be read. */
export const isRange = (range: string) => !!testOf(range);

/** Whether `version` is in `range`, written as npm's: "^1.4.0" takes 1.4.0 and later but not 2.0.0,
 * and below 1.0.0 a new minor version counts as breaking ("^0.4.0" takes 0.4.x alone). A
 * pre-release is compared like any other version: whether it is offered at all is the caller's to say.
 * False for what is no version or no range. */
export const inRange = (version: string, range: string): boolean =>
  isVersion(version) && !!testOf(range)?.(version);
