// What an install brings, and doing it (statewalker/statewalker-root#966): the releases found in the
// repositories that fit together with what is here (core.sdk resolve.ts), each with what its
// manifest says; then exactly those, fetched, checked and given to the runtime as one change.

import {
  type Ctx,
  Fragments,
  fail,
  type HostFragment,
  type InstalledArchive,
  type ReleaseToInstall,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import {
  compareReleases,
  FRAGMENT_HOSTS,
  type FragmentManifest,
  type InstalledRelease,
  isPrerelease,
  type ReleaseFacts,
  type ReleaseRef,
  ResolveError,
  type ResolveProblem,
  readManifest,
  resolveReleases,
} from "@statewalker/core.sdk/archive";
import {
  InstallFragments,
  type Offer,
  type PlannedRelease,
  type RepositoryProblem,
  RollBack,
} from "./api.js";
import { MANIFEST, type Release, type Shelf, sha256 } from "./names.js";
import { placesOf, Repositories } from "./repositories.js";

export const callerOf = (ctx: Ctx) => (ctx.caller ? { caller: ctx.caller } : {});

export interface Wanted {
  id: string;
  range?: string;
  /** The repository of builds whose newest development build it is. */
  build?: string;
}

/** The repository of a fragment its owner uploaded: none, so nothing updates it from one. */
const UPLOADED = "";

const factsOf = ({ manifest }: InstalledArchive): ReleaseFacts =>
  manifest ?? { platform: "*", hosts: [...FRAGMENT_HOSTS], requires: [] };

const developed = (now: InstalledArchive | undefined) => !!now?.origin?.development;

function installedOf(fragments: HostFragment[]): InstalledRelease[] {
  return fragments.flatMap(({ id, installed }) =>
    installed
      ? [
          {
            id,
            version: installed.version,
            repository: installed.origin?.repository ?? UPLOADED,
            facts: factsOf(installed),
          },
        ]
      : [],
  );
}
/** The host's own fragments. */
const ownOf = (fragments: HostFragment[]) =>
  Object.fromEntries(fragments.filter((f) => !f.installed).map((f) => [f.id, f.version]));

/** The releases of the repositories, in their order, read for one command. */
class Offers {
  readonly repositories: Repositories;
  readonly #ctx: Ctx;
  #manifests = new Map<string, Promise<{ manifest: FragmentManifest; digest: string }>>();

  constructor(ctx: Ctx) {
    this.#ctx = ctx;
    this.repositories = new Repositories(ctx);
  }

  /** Each repository with what it holds, those an index names in its place. */
  async *shelves(id?: string): AsyncGenerator<{ uri: string; shelf: Shelf }> {
    const seen = new Set<string>();
    for (const { uri } of await placesOf(this.#ctx)) {
      const shelf = await this.repositories.shelf(uri);
      if (!shelf) continue;
      yield { uri, shelf };
      if (!id) continue;
      for (const { repository } of (shelf.index ?? []).filter((f) => f.id === id)) {
        if (seen.has(repository)) continue;
        seen.add(repository);
        const its = await this.repositories.shelf(repository);
        if (its) yield { uri: repository, shelf: its };
      }
    }
  }

  /** `id`'s releases, by repository in order; `tied`: the repository it was installed from. */
  async releases(id: string, tied?: string): Promise<(ReleaseRef & Release)[]> {
    const found = new Map<string, Shelf>();
    if (tied === undefined)
      for await (const { uri, shelf } of this.shelves(id)) found.set(uri, shelf);
    else if (tied !== UPLOADED) {
      const shelf = await this.repositories.shelf(tied);
      if (shelf) found.set(tied, shelf);
    }
    return [...found].flatMap(([repository, shelf]) =>
      shelf.releases.filter((r) => r.id === id).map((r) => ({ ...r, repository })),
    );
  }

  /** The newest development build of `id` in the repository of builds `from`. */
  async build(id: string, from: string): Promise<(ReleaseRef & Release) | undefined> {
    const uri = from.replace(/\/+$/, "");
    const build = (await this.repositories.shelf(uri))?.builds.find((b) => b.id === id);
    return build && { ...build, repository: uri };
  }

  /** The manifest of a release, which must be the one its tag names. */
  manifest(release: ReleaseRef & Release) {
    const key = `${release.repository} ${release.commit}`;
    let read = this.#manifests.get(key);
    if (!read) {
      read = this.repositories.file(release.repository, release, MANIFEST).then(async (text) => {
        const manifest = readManifest(JSON.parse(text));
        const { id, version } = release;
        if (manifest.id !== id || manifest.version !== version)
          throw new Error(
            `The tag ${id}@${version} names ${manifest.id}@${manifest.version} in ${release.repository}`,
          );
        return { manifest, digest: await sha256(text) };
      });
      this.#manifests.set(key, read);
    }
    return read;
  }
}

export interface Plan {
  releases: PlannedRelease[];
  problems: RepositoryProblem[];
}
/** A plan, or why there is none. */
export type Planned = Plan | { unresolved: Unresolved };
export type Unresolved = Omit<ResolveProblem, "code"> & {
  code: ResolveProblem["code"] | "blocked" | "moved";
  reason: string;
};

const hasViews = ({ files }: FragmentManifest) => files.some((f) => f.role === "client");

/** What a publisher says of a release, one line each, and what the host holds it to. */
function claimsOf(manifest: FragmentManifest): string[] {
  const { enforced, declared } = manifest.permissions;
  const all = {
    binding: enforced.bindings,
    code: hasViews(manifest) ? ["views in your page"] : [],
    network: declared?.network ?? [],
    fragment: declared?.fragments ?? [],
    "admin command": declared?.adminCommands ?? [],
    "agent command": declared?.agentCommands ?? [],
  };
  return Object.entries(all).flatMap(([kind, names]) => names.map((name) => `${kind}: ${name}`));
}

async function resolve(ctx: Ctx, wanted: Wanted[], prereleases = false) {
  const offers = new Offers(ctx);
  const api = ctx.get(Fragments);
  const fragments = await api.list(callerOf(ctx));
  const here = new Map(fragments.map((f) => [f.id, f.installed]));
  // a development build has its version from package.json, and takes the place of any
  const replaced = new Set(
    wanted.filter((w) => w.build || developed(here.get(w.id))).map((w) => w.id),
  );
  const installed = installedOf(fragments).filter((r) => !replaced.has(r.id));
  const none = { ranges: [], versions: [] };
  const known = new Map<string, ReleaseRef & Release>();
  let unresolved: Unresolved | undefined;
  const builds = new Map(wanted.flatMap(({ id, build }) => (build ? [[id, build]] : [])));
  const releases = async (id: string) => {
    const from = builds.get(id);
    if (from !== undefined) {
      const build = await offers.build(id, from);
      if (build) known.set(`${build.repository} ${id}@${build.version}`, build);
      return build ? [build] : [];
    }
    const now = here.get(id);
    const tied = now && (now.origin?.repository ?? UPLOADED);
    // one whose development builds run here takes a stable version from wherever there is one
    const others = developed(now) ? await offers.releases(id) : [];
    const own = (await offers.releases(id, tied)).filter(
      (r) => !others.some((o) => o.repository === r.repository),
    );
    const all = [...others, ...own];
    for (const r of all) {
      known.set(`${r.repository} ${id}@${r.version}`, r);
      if (
        r.version === now?.version &&
        now.origin &&
        !now.origin.development &&
        r.commit !== now.origin.commit
      )
        unresolved ??= {
          ...none,
          id,
          code: "moved",
          reason: `The tag ${id}@${r.version} moved in ${r.repository} since it was installed: a release never changes, so nothing is taken from there`,
        };
    }
    return all;
  };
  const refOf = (r: ReleaseRef) =>
    known.get(`${r.repository} ${r.id}@${r.version}`) as ReleaseRef & Release;
  try {
    const found = await resolveReleases({
      wanted,
      platform: api.platform,
      bundled: ownOf(fragments),
      installed,
      releases,
      facts: async (r) => (await offers.manifest(refOf(r))).manifest,
      prereleases: prereleases || builds.size > 0,
    });
    const blocked = new Set(api.blocked(callerOf(ctx)));
    const stopped = found.find((r) => blocked.has(r.id))?.id;
    if (stopped)
      unresolved ??= {
        ...none,
        id: stopped,
        code: "blocked",
        reason: `"${stopped}" is blocked in this workspace`,
      };
    if (unresolved) return { unresolved };
    const running = (r: ReleaseRef) => refOf(r).commit === here.get(r.id)?.origin?.commit;
    const plan = await Promise.all(
      found
        .filter((r) => !running(r))
        .map(async (r) => {
          const release = refOf(r);
          const { manifest, digest } = await offers.manifest(release);
          const now = here.get(r.id);
          return {
            release,
            manifest,
            digest,
            requiredBy: r.requiredBy,
            now,
            development: builds.has(r.id),
            brought: !wanted.some((w) => w.id === r.id),
          };
        }),
    );
    return { plan, offers };
  } catch (e) {
    if (e instanceof ResolveError) return { unresolved: { ...e.problem, reason: e.message } };
    throw e;
  }
}
type Step = Extract<Awaited<ReturnType<typeof resolve>>, { plan: unknown }>["plan"][number];

function shown({ release, manifest, digest, requiredBy, now, development }: Step): PlannedRelease {
  const { enforced, declared } = manifest.permissions;
  const before = now?.manifest ? claimsOf(now.manifest) : [];
  return {
    id: release.id,
    title: manifest.title,
    description: manifest.description,
    version: release.version,
    ...(now ? { from: now.version } : {}),
    requiredBy,
    repository: release.repository,
    commit: release.commit,
    manifest: digest,
    size: manifest.files.reduce((sum, f) => sum + f.size, 0),
    permissions: { bindings: [...enforced.bindings], page: hasViews(manifest), ...declared },
    adds: now ? claimsOf(manifest).filter((claim) => !before.includes(claim)) : [],
    ...(development ? { development } : {}),
    signed: false,
  };
}

/** What an install of `wanted` would bring. */
export async function planInstall(
  ctx: Ctx,
  wanted: Wanted[],
  prereleases?: boolean,
): Promise<Planned> {
  const found = await resolve(ctx, wanted, prereleases);
  if (found.unresolved) return { unresolved: found.unresolved };
  return { releases: found.plan.map(shown), problems: found.offers.repositories.problems };
}

/** The reason of a refusal that is no matter of access, which stays what it is. */
export function reasonOf(e: unknown): string {
  if (e instanceof AuthError || !(e instanceof Error)) throw e;
  return e.message;
}

/** Installs what `wanted` brings, once it is what was approved. */
export async function installApproved(
  ctx: Ctx,
  wanted: Wanted[],
  approved: { id: string; version: string; manifest: string }[],
  prereleases?: boolean,
): Promise<string[]> {
  const found = await resolve(ctx, wanted, prereleases);
  if (found.unresolved) return fail(InstallFragments, "unresolved", found.unresolved);
  const { plan, offers } = found;
  const line = (r: { id: string; version: string; manifest: string }) =>
    `${r.id}@${r.version} ${r.manifest}`;
  const seen = new Set(approved.map(line));
  const now = new Map(
    plan.map((r) => [line({ ...r.release, manifest: r.digest }), r.release.id] as const),
  );
  const ids = [
    ...[...now].filter(([l]) => !seen.has(l)).map(([, id]) => id),
    ...approved.filter((r) => !now.has(line(r))).map((r) => r.id),
  ];
  if (ids.length) return fail(InstallFragments, "changed", { ids: [...new Set(ids)] });
  if (!plan.length) return [];
  try {
    const releases: ReleaseToInstall[] = [];
    for (const { release, manifest, digest, development, brought } of plan) {
      const files: Record<string, string> = {};
      for (const { file } of manifest.files)
        files[file] ??= await offers.repositories.file(release.repository, release, file);
      releases.push({
        archive: { manifest, files },
        origin: {
          repository: release.repository,
          commit: release.commit,
          manifest: digest,
          ...(development ? { development } : {}),
        },
        ...(brought ? { brought } : {}),
      });
    }
    await ctx.get(Fragments).install(releases, callerOf(ctx));
  } catch (e) {
    return fail(InstallFragments, "refused", { reason: reasonOf(e) });
  }
  return plan.map((r) => r.release.id);
}

/** Copies the stable version `version` of `id` (the newest, of the one fragment there) from the
 * folder `from` to the folder `to`. */
export async function publish(
  ctx: Ctx,
  from: string,
  to: string,
  { id, version }: { id?: string; version?: string },
): Promise<{ id: string; version: string; commit: string }> {
  const repositories = new Repositories(ctx);
  const uri = from.replace(/\/+$/, "");
  const shelf = await repositories.shelf(uri);
  if (!shelf) throw new Error(repositories.problems[0]?.message);
  const ids = [...new Set(shelf.releases.map((r) => r.id))];
  if (!id && ids.length > 1) throw new Error(`Say which one: ${uri} has ${ids.join(", ")}`);
  const [release] = shelf.releases
    .filter((r) => r.id === (id ?? ids[0]) && (!version || r.version === version))
    .sort((a, b) => compareReleases(b.version, a.version));
  if (!release)
    throw new Error(
      `${uri} has no stable version${version ? ` ${version}` : ""}${id ? ` of ${id}` : ""}`,
    );
  return repositories.publish(uri, release, to);
}

/** Goes back to the version of `id` before its last update, when it still fits the others. */
export async function rollBack(ctx: Ctx, id: string): Promise<string> {
  const refuse = (reason: string) => fail(RollBack, "refused", { reason });
  const api = ctx.get(Fragments);
  const fragments = await api.list(callerOf(ctx));
  const now = fragments.find((f) => f.id === id)?.installed;
  const previous = now?.previous;
  if (!now || !previous) return refuse(`"${id}" has no previous version here`);
  const installed = installedOf(fragments);
  try {
    // the others as they are: nothing comes along
    await resolveReleases({
      wanted: [{ id, range: previous.version }],
      platform: api.platform,
      bundled: ownOf(fragments),
      installed,
      releases: async (other) =>
        other === id
          ? [{ id, version: previous.version, repository: now.origin?.repository ?? UPLOADED }]
          : [],
      facts: async () => factsOf(previous),
      prereleases: true,
    });
    const { archive: hash, origin } = previous;
    await api.install([{ archive: { id, hash }, ...(origin ? { origin } : {}) }], callerOf(ctx));
  } catch (e) {
    return refuse(reasonOf(e));
  }
  return previous.version;
}

/** The fragments the repositories have, each from the first that has it. */
export async function search(
  ctx: Ctx,
  query = "",
  prereleases = false,
): Promise<{ fragments: Offer[]; problems: RepositoryProblem[] }> {
  const offers = new Offers(ctx);
  const here = new Map((await ctx.get(Fragments).list(callerOf(ctx))).map((f) => [f.id, f]));
  const found = new Map<string, Promise<Offer | undefined>>();
  const installed = (id: string) => {
    const version = here.get(id)?.installed?.version;
    return version ? { installed: version } : {};
  };
  const read = async (release: ReleaseRef & Release): Promise<Offer | undefined> => {
    try {
      const { title, description } = (await offers.manifest(release)).manifest;
      const { id, version, repository } = release;
      return { id, title, description, version, repository, ...installed(id) };
    } catch (e) {
      offers.repositories.problems.push({
        repository: release.repository,
        message: (e as Error).message,
      });
      return undefined;
    }
  };
  /** The newest release of `id` in the repository `uri`. */
  const newest = (uri: string, shelf: Shelf, id: string) => {
    const [last] = shelf.releases
      .filter((r) => r.id === id && (prereleases || !isPrerelease(r.version)))
      .sort((a, b) => compareReleases(b.version, a.version));
    return last && { ...last, repository: uri };
  };
  for await (const { uri, shelf } of offers.shelves()) {
    for (const id of new Set(shelf.releases.map((r) => r.id))) {
      const release = newest(uri, shelf, id);
      if (release && !found.has(id)) found.set(id, read(release));
    }
    for (const { id, repository, title, description } of shelf.index ?? [])
      if (!found.has(id))
        found.set(
          id,
          Promise.resolve({
            id,
            title: title ?? id,
            description: description ?? "",
            repository,
            ...installed(id),
          }),
        );
  }
  // what is installed is updated from its own repository, whoever else has it
  for (const [id, { installed: now }] of here) {
    const uri = now?.origin?.repository;
    const shelf = uri && (await offers.repositories.shelf(uri));
    const release = shelf && newest(uri, shelf, id);
    if (release) found.set(id, read(release));
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all = (await Promise.all(found.values())).filter((o): o is Offer => !!o);
  return {
    fragments: all
      .filter(({ id, title, description }) => {
        const text = `${id} ${title} ${description}`.toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)),
    problems: offers.repositories.problems,
  };
}
