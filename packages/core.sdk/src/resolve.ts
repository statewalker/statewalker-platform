// Which releases an install takes from the repositories (statewalker/statewalker-root#966; ADR
// fragment-archives-in-git-repositories, points 5 and 6): one version of each fragment, fitting the
// platform and every range. The repositories are asked in the user's order, and the first that has a
// fitting version gives it, its newest. Pure: where releases are read from is the caller's.

import type { FragmentHost, FragmentManifest } from "./manifest.js";
import { compareReleases, inRange, isPrerelease } from "./versions.js";

/** A release a repository offers. */
export interface ReleaseRef {
  id: string;
  version: string;
  /** The repository it is in, by the name the caller gives it. */
  repository: string;
}

/** What the resolver reads of a manifest. */
export type ReleaseFacts = Pick<FragmentManifest, "platform" | "requires" | "hosts">;

/** A fragment installed from a repository; it stays tied to that. */
export interface InstalledRelease extends ReleaseRef {
  facts: ReleaseFacts;
}

export interface ResolveInput {
  /** What is asked for, each with a range or none. One that is installed moves to its newest
   * version that fits. */
  wanted: { id: string; range?: string }[];
  /** The platform's version, and the host it runs on. */
  platform: string;
  host?: FragmentHost;
  /** The host's own fragments, with their versions, undefined for one that says none (it fits any
   * range): never taken from a repository. */
  bundled: Readonly<Record<string, string | undefined>>;
  installed?: readonly InstalledRelease[];
  /** The releases of `id`, the repositories in the user's order (each may be in any order). */
  releases(id: string): Promise<readonly ReleaseRef[]>;
  facts(release: ReleaseRef): Promise<ReleaseFacts>;
  /** Whether pre-releases are offered. */
  prereleases?: boolean;
}

/** One release of the answer. */
export interface ResolvedRelease extends ReleaseRef {
  /** The fragments that require it; none for one that was asked for. */
  requiredBy: string[];
  /** The version it replaces. */
  from?: string;
}

/** Why no set of versions works. */
export interface ResolveProblem {
  /** `not-found`: no repository has the fragment. `conflict`: no version fits every range.
   * `platform`: those that fit need another platform or host. */
  code: "not-found" | "conflict" | "platform";
  id: string;
  /** The ranges asked of it, and by which fragments; `by` is absent for the user's own. */
  ranges: { range: string; by?: string }[];
  /** The versions there are. */
  versions: string[];
}

export class ResolveError extends Error {
  constructor(readonly problem: ResolveProblem) {
    super(messageOf(problem));
    this.name = "ResolveError";
  }
}

function messageOf({ code, id, ranges, versions }: ResolveProblem): string {
  const asked = ranges
    .map(({ range, by }) => (by ? `"${by}" requires ${range}` : `${range} is asked for`))
    .join(", ");
  const has = versions.length ? ` (there is ${versions.slice(0, 5).join(", ")})` : "";
  const why = asked ? `: ${asked}` : "";
  if (code === "not-found") return `No repository has the fragment "${id}"${why}`;
  if (code === "platform") return `No version of "${id}" runs on this platform${why}${has}`;
  return `No version of "${id}" fits${why}${has}`;
}

/** The most releases tried before giving up: a set of repositories no one can satisfy ends. */
const TRIES = 2_000;

interface Constraint {
  range: string;
  by?: string;
}

/** The releases to install so that everything wanted works, with those already installed; none for
 * what is there already. Throws a `ResolveError`. */
export async function resolveReleases(o: ResolveInput): Promise<ResolvedRelease[]> {
  const installed = new Map((o.installed ?? []).map((r) => [r.id, r]));
  const wanted = new Map(o.wanted.map((w) => [w.id, w]));
  const listed = new Map<string, Promise<readonly ReleaseRef[]>>();
  const known = new Map<string, Promise<ReleaseFacts>>();
  let problem: ResolveProblem | undefined;
  let tries = 0;

  const list = (id: string) => {
    let releases = listed.get(id);
    if (!releases) {
      releases = o.releases(id);
      listed.set(id, releases);
    }
    return releases;
  };
  const factsOf = (r: ReleaseRef) => {
    const now = installed.get(r.id);
    if (now?.version === r.version) return Promise.resolve(now.facts);
    const key = `${r.repository}\n${r.id}@${r.version}`;
    let facts = known.get(key);
    if (!facts) {
      facts = o.facts(r);
      known.set(key, facts);
    }
    return facts;
  };

  /** The releases of `id` in the order they are tried. */
  const candidates = async (id: string): Promise<ReleaseRef[]> => {
    const now = installed.get(id);
    const all = (await list(id)).filter(
      (r) =>
        (!now || r.repository === now.repository) &&
        (o.prereleases || !isPrerelease(r.version) || r.version === now?.version),
    );
    const repositories = [...new Set(all.map((r) => r.repository))];
    const ordered = repositories.flatMap((name) =>
      all
        .filter((r) => r.repository === name)
        .sort((a, b) => compareReleases(b.version, a.version)),
    );
    if (!now) return ordered;
    // what is installed stays as it is unless it was asked for, and even when its repository no
    // longer has it; nothing goes back to an older version unless a range says so
    const kept = { id, version: now.version, repository: now.repository };
    const others = ordered.filter((r) => r.version !== now.version);
    const newer = others.filter((r) => compareReleases(r.version, now.version) > 0);
    const older = others.filter((r) => !newer.includes(r));
    return wanted.has(id) ? [...newer, kept, ...older] : [kept, ...newer, ...older];
  };

  /** Notes why a branch ended: the first one, on the way everyone would prefer, is told. */
  const fail = (p: ResolveProblem) => {
    problem ??= p;
    return undefined;
  };

  type Chosen = ReadonlyMap<string, ReleaseRef>;
  type Constraints = ReadonlyMap<string, readonly Constraint[]>;

  const solve = async (
    pending: readonly string[],
    chosen: Chosen,
    constraints: Constraints,
  ): Promise<Chosen | undefined> => {
    const [id, ...rest] = pending;
    if (id === undefined) return chosen;
    if (chosen.has(id)) return solve(rest, chosen, constraints);
    const ranges = constraints.get(id) ?? [];
    if (Object.hasOwn(o.bundled, id)) {
      const own = o.bundled[id];
      if (own === undefined || ranges.every((c) => inRange(own, c.range)))
        return solve(rest, chosen, constraints);
      return fail({ code: "conflict", id, ranges: [...ranges], versions: [own] });
    }
    const all = await candidates(id);
    const versions = all.map((r) => r.version);
    if (!all.length) return fail({ code: "not-found", id, ranges: [...ranges], versions });
    const fitting = all.filter((r) => ranges.every((c) => inRange(r.version, c.range)));
    if (!fitting.length) return fail({ code: "conflict", id, ranges: [...ranges], versions });
    let runs = false;
    for (const release of fitting) {
      if (++tries > TRIES) return undefined;
      const { platform, hosts, requires = [] } = await factsOf(release);
      if (!inRange(o.platform, platform) || (o.host && !hosts.includes(o.host))) continue;
      runs = true;
      const next = new Map(constraints);
      const more: string[] = [];
      for (const { fragment, range = "*" } of requires) {
        if (!fragment || fragment === id) continue;
        const now = next.get(fragment) ?? [];
        if (!now.some((c) => c.by === id && c.range === range))
          next.set(fragment, [...now, { range, by: id }]);
        more.push(fragment);
      }
      const clash = more.find((f) => {
        const version = chosen.get(f)?.version;
        return version && !(next.get(f) ?? []).every((c) => inRange(version, c.range));
      });
      if (clash) {
        const there = (await candidates(clash)).map((r) => r.version);
        fail({
          code: "conflict",
          id: clash,
          ranges: [...(next.get(clash) ?? [])],
          versions: there,
        });
        continue;
      }
      const solved = await solve([...rest, ...more], new Map(chosen).set(id, release), next);
      if (solved) return solved;
    }
    if (!runs) fail({ code: "platform", id, ranges: [...ranges], versions });
    return undefined;
  };

  const start = new Map<string, Constraint[]>();
  for (const { id, range } of o.wanted) if (range) start.set(id, [{ range }]);
  const solved = await solve([...wanted.keys(), ...installed.keys()], new Map(), start);
  if (!solved)
    throw problem
      ? new ResolveError(problem)
      : new Error("The fragments' requirements are too many to resolve");
  const requiredBy = new Map<string, string[]>();
  for (const release of solved.values())
    for (const { fragment } of (await factsOf(release)).requires ?? [])
      if (fragment && fragment !== release.id) {
        const by = requiredBy.get(fragment) ?? [];
        if (!by.includes(release.id)) requiredBy.set(fragment, [...by, release.id]);
      }
  return [...solved.values()]
    .filter((r) => installed.get(r.id)?.version !== r.version)
    .map((r) => {
      const from = installed.get(r.id)?.version;
      return { ...r, requiredBy: requiredBy.get(r.id) ?? [], ...(from ? { from } : {}) };
    });
}
