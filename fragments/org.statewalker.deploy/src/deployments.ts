// The deployments' work in the runtime: a release made of a project and put in use, another put in
// use, a deployment ended. What the caller may do is checked here; the rest is the runtime's own work.

import {
  Access,
  type Ctx,
  isPublicName,
  type Mount,
  type ProjectData,
  Projects,
  PublicAddresses,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Build, outputFolder } from "@statewalker/fragment.build/api";
import { GetStatus } from "@statewalker/fragment.git/api";
import { BUILT_NATURE, Releases } from "@statewalker/fragment.scripts/api";
import { WorkerReleases } from "@statewalker/fragment.workers/api";
import {
  type Deployment,
  DeploymentsChanged,
  type Erased,
  ID,
  KEPT_RELEASES,
  type Release,
  type Visitors,
} from "./api.js";
import { fill, MANIFEST, manifestOf } from "./release.js";
import {
  BACKEND,
  type DeployedSpec,
  deployed,
  filesOf,
  instancesIn,
  moved,
  specOf,
} from "./storage.js";
import { LINK } from "./visits.js";

export const as = ({ caller }: Pick<Ctx, "caller">) => (caller ? { caller } : {});
export const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

/** What erases a deployment or writes it elsewhere is for a person, never for an agent, whichever way
 * it came. An agent deploys and goes back once its person agreed (`ASK_FIRST`, api.ts). */
export function asPerson(ctx: Ctx) {
  if (ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).agent !== undefined)
    throw new AuthError(403, "This is for people, not for agents");
}
export const mayWrite = (ctx: Ctx, uri: string) => {
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
};

/** The runtimes assembled here, by workspace id: what mounts and unmounts as the runtime's own work,
 * where a command's scope acts as its caller. */
const own = new Map<string, Ctx["runtime"]>();
export function started({ workspace, runtime }: Ctx): () => void {
  own.set(workspace.id, runtime);
  return () => {
    if (own.get(workspace.id) === runtime) own.delete(workspace.id);
  };
}
function runtimeOf({ id }: Workspace) {
  const runtime = own.get(id);
  if (!runtime) throw new Error("The deployments of this runtime have not started");
  return runtime;
}

export const releasesOf = (workspace: Workspace) =>
  workspace.registry.has(Releases.id) ? workspace.requireFor(Releases, undefined) : undefined;

/** The host's public addresses; undefined on a host without any. */
export function addressesOf(workspace: Workspace) {
  if (!workspace.registry.has(PublicAddresses.id)) return undefined;
  const addresses = workspace.requireFor(PublicAddresses, undefined);
  return addresses.url("a") ? addresses : undefined;
}
export const workersOf = (workspace: Workspace) =>
  workspace.registry.has(WorkerReleases.id)
    ? workspace.requireFor(WorkerReleases, undefined)
    : undefined;
/** Whether the deployment at `mount` has a Worker. */
export const hasWorker = async (workspace: Workspace, uri: string) =>
  !!(await workersOf(workspace)?.has(uri));

/** One change of a deployment after the other, by the workspace and the mount point. */
const turns = new Map<string, Promise<unknown>>();
export function inTurn<T>({ id }: Workspace, name: string, work: () => Promise<T>): Promise<T> {
  const key = `${id}/${name}`;
  const now = (turns.get(key) ?? Promise.resolve()).then(work, work);
  const settled = now
    .catch(() => {})
    .then(() => {
      if (turns.get(key) === settled) turns.delete(key);
    });
  turns.set(key, settled);
  return now;
}

export async function infoOf(workspace: Workspace, mount: Mount): Promise<Deployment> {
  const { deployment, release } = specOf(mount) as DeployedSpec;
  const { project, releases, opened } = await instancesIn(workspace).of(deployment).read();
  const url = opened.address && addressesOf(workspace)?.url(opened.address);
  const address = url ? { address: { url, visitors: opened.visitors } } : {};
  return { name: mount.title, uri: mount.root, project, release, releases, ...address };
}

/** The deployments that `sees` lets through. */
export const list = ({ workspace }: Pick<Ctx, "workspace">, sees: (uri: string) => boolean) =>
  Promise.all(
    deployed(workspace)
      .filter(({ mount }) => sees(mount.root))
      .map(({ mount }) => infoOf(workspace, mount)),
  );
/** Whether the caller sees a deployment; the runtime sees all. */
export function seenBy(
  { workspace }: Pick<Ctx, "workspace">,
  caller?: string,
): (uri: string) => boolean {
  const access = caller ? workspace.require(Access).of({ caller }) : undefined;
  return (uri) => access?.(uri) !== "hidden";
}

/** The deployment that a caller names. */
export function find(ctx: Ctx, name: string): Mount | undefined {
  const wanted = name.replace(/\/+$/, "");
  const sees = seenBy(ctx, ctx.caller);
  return deployed(ctx.workspace)
    .map(({ mount }) => mount)
    .find((m) => (m.root === wanted || m.title === wanted) && sees(m.root));
}

/** The last commit of the project, and how many files are changed since: 0, its folder holds the
 * commit's files, all of them and no others. */
async function stateOf({ workspace, runtime }: Ctx, project: string) {
  if (!workspace.registry.command(GetStatus.id)) return undefined;
  // not a repository: no commit
  const status = await runtime.run(GetStatus, { project }).catch(() => undefined);
  if (!status?.head) return undefined;
  return { commit: status.head, changed: status.clean ? 0 : status.entries.length };
}

export const nameFor = (project: string) =>
  project
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/, "") || "project";

type Refused =
  | { refused: "nothing" | "uncommitted" }
  | { refused: "not-built"; builders: string }
  | { refused: "hidden"; uri: string }
  | { refused: "taken"; by: string };

/** Makes a release of `project` and puts it in use. */
export async function deploy(
  ctx: Ctx,
  project: ProjectData,
  name: string,
  stable: boolean,
): Promise<Mount | Refused> {
  const { workspace, runtime } = ctx;
  mayWrite(ctx, project.uri);
  const there = () => deployed(workspace).find(({ mount }) => mount.title === name);
  const had = there();
  if (had) {
    mayWrite(ctx, had.mount.root);
    const { project: from } = await infoOf(workspace, had.mount);
    if (from !== project.uri) return { refused: "taken", by: from };
  }
  const uri = `resource://deployed/${name}`;
  // whoever sees the deployment reads the release
  if (workspace.require(Access).hides?.(project.uri, uri)) return { refused: "hidden", uri };
  const before = await stateOf(ctx, project.uri);
  if (stable && (!before || before.changed)) return { refused: "uncommitted" };
  if (workspace.registry.command(Build.id)) {
    const { builds } = await runtime.run(Build, { project: project.uri });
    const failed = builds.filter((b) => b.state !== "ok").map((b) => b.title);
    if (failed.length) return { refused: "not-built", builders: failed.join(", ") };
  }

  const worker = await workersOf(workspace)?.take(project.uri);
  if (worker === null)
    return { refused: "not-built", builders: await ctx.t("view.worker", "Worker") };

  const key = had?.spec.deployment ?? crypto.randomUUID();
  const instance = instancesIn(workspace).of(key);
  const id = await instance.next();
  const files = filesOf(instance, id);
  const its = (await workspace.requireFor(Projects, undefined).of(project.uri)) ?? project;
  const scripts = await releasesOf(workspace)?.take(project.uri);
  let release: Release;
  try {
    const { pages, ...size } = await fill(ctx, its, files, uri, worker?.leave);
    if (!pages && !scripts && !worker) return { refused: "nothing" };
    const manifest = await manifestOf(ctx, name, its.manifest);
    await files.write(MANIFEST, [new TextEncoder().encode(JSON.stringify(manifest, null, 2))]);
    for (const [path, text] of Object.entries(worker?.files ?? {})) {
      const bytes = new TextEncoder().encode(text);
      await files.write(`/${path}`, [bytes]);
      size.files++;
      size.bytes += bytes.length;
    }
    // changed while it was copied, or an earlier version of the scripts in use: it is no commit's
    const after = before && (await stateOf(ctx, project.uri));
    const same = !!before && !before.changed && !after?.changed && after?.commit === before.commit;
    const commit = same && scripts?.newest !== false ? before.commit : undefined;
    const since = !commit && after?.changed ? after : undefined;
    if (stable && !commit) return { refused: "uncommitted" };
    const by = whose(ctx);
    release = {
      id,
      at: Date.now(),
      ...(by && { by }),
      ...(commit && { commit }),
      ...(since && { since }),
      stable,
      ...size,
    };
    await instance.add(project.uri, release, scripts);
  } finally {
    // one that was not made leaves nothing
    if (!(await instance.read()).releases.some((r) => r.id === id))
      await (had ? instance.drop([id]) : instancesIn(workspace).erase(key));
  }
  if (!had) {
    const spec: DeployedSpec = { backend: BACKEND, type: BACKEND, deployment: key, release: id };
    await runtimeOf(workspace).addMount({
      name: `deployed-${name}`,
      title: name,
      mountPoint: `deployed/${name}`,
      ofRuntime: true,
      files: spec,
    });
  }
  return use(ctx, (there() as { mount: Mount }).mount, id);
}

/** Puts `release` in use, with its scripts. */
async function use(ctx: Ctx, { name }: Mount, release: string): Promise<Mount> {
  const { workspace } = ctx;
  const { spec, mount: old } = deployed(workspace).find((d) => d.mount.name === name) as {
    spec: DeployedSpec;
    mount: Mount;
  };
  const instance = instancesIn(workspace).of(spec.deployment);
  if (spec.release !== release)
    await runtimeOf(workspace).updateMount(old.name, { files: { ...spec, release } });
  await instance.using(release);
  const mount = workspace.mount(name);
  const project = await workspace.requireFor(Projects, undefined).of(mount.root);
  moved(workspace, mount, outputFolder(project ?? {}));
  // with none, those of the release before end
  const scripts = (await instance.scripts(release)) ?? undefined;
  await releasesOf(workspace)?.put(mount.root, scripts, whose(ctx) || undefined);
  await workersOf(workspace)?.put(mount.root);
  const { releases } = await instance.read();
  const past = releases.filter((r) => !r.stable && r.id !== release).slice(KEPT_RELEASES);
  if (past.length) await instance.drop(past.map((r) => r.id));
  workspace.publish(DeploymentsChanged, { deployment: mount.title });
  return mount;
}

/** Puts another release of a deployment in use; undefined when it has no such one. */
export async function useRelease(ctx: Ctx, mount: Mount, release: string) {
  mayWrite(ctx, mount.root);
  const { releases } = await infoOf(ctx.workspace, mount);
  return releases.some((r) => r.id === release) ? use(ctx, mount, release) : undefined;
}

/** What a deployment keeps. */
export async function keptOf({ workspace }: Ctx, mount: Mount): Promise<Erased> {
  const { releases } = await infoOf(workspace, mount);
  const none = { tables: 0, blobs: 0, variables: 0, sources: 0, schedules: 0 };
  const kept = await releasesOf(workspace)?.kept(mount.root);
  const its = await workersOf(workspace)?.kept(mount.root);
  const { tables, blobs, variables, sources, schedules } = kept ?? none;
  return {
    ...{ releases: releases.length, tables, blobs, sources, schedules },
    objects: its?.objects ?? 0,
    variables: variables + (its?.variables ?? 0),
  };
}

const random = (bytes: number) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** Gives it an address of its own; undefined when `wanted` is taken. */
async function addressFor(workspace: Workspace, mount: Mount, wanted?: string) {
  const { deployment } = specOf(mount) as DeployedSpec;
  const own = isPublicName(mount.title) ? mount.title : `site-${mount.title}`.slice(0, 63);
  const another = () => `${own.slice(0, 54).replace(/-+$/, "")}-${random(4)}`;
  for (const name of wanted ? [wanted] : [own, another(), another()])
    if (await addressesOf(workspace)?.take(ID, deployment, name)) return name;
  return undefined;
}

/** Says who may open a deployment without an account. */
export async function openTo(
  { workspace }: Ctx,
  mount: Mount,
  visitors: Visitors,
  { address: wanted, newLink }: { address?: string; newLink?: boolean },
): Promise<undefined | { refused: "address-taken" | "has-address" }> {
  const instance = instancesIn(workspace).of((specOf(mount) as DeployedSpec).deployment);
  const { opened } = await instance.read();
  let { address, key } = opened;
  if (address && wanted && wanted !== address) return { refused: "has-address" };
  if (!address && visitors !== "nobody") {
    const given = await addressFor(workspace, mount, wanted);
    if (!given) return { refused: "address-taken" };
    address = given;
  }
  if (newLink || (visitors === "link" && !key)) key = random(16);
  await instance.open({ address, visitors, key });
  workspace.publish(DeploymentsChanged, { deployment: mount.title });
  return undefined;
}

/** The secret link of a deployment that is open to who has it. For its administrators alone. */
export async function linkOf(workspace: Workspace, mount: Mount): Promise<string | undefined> {
  const instance = instancesIn(workspace).of((specOf(mount) as DeployedSpec).deployment);
  const { address, visitors, key } = (await instance.read()).opened;
  const url = visitors === "link" && addressesOf(workspace)?.url(address);
  return url ? `${url}/?${LINK}=${key}` : undefined;
}

/** Ends a deployment and erases all it keeps. */
export async function remove(ctx: Ctx, mount: Mount): Promise<void> {
  const { workspace } = ctx;
  const { deployment } = specOf(mount) as DeployedSpec;
  await releasesOf(workspace)?.erase(mount.root, as(ctx));
  const { address } = (await instancesIn(workspace).of(deployment).read()).opened;
  // nothing answers there any more; it stays this runtime's
  if (address) await addressesOf(workspace)?.free(address);
  await workersOf(workspace)?.erase(mount.root, as(ctx));
  await runtimeOf(workspace).removeMount(mount.name);
  await instancesIn(workspace).erase(deployment);
  workspace.publish(DeploymentsChanged, { deployment: mount.title });
}

/** A deployment that an import brought: its files are there now. */
export async function imported(workspace: Workspace, deployment: string): Promise<void> {
  for (const { mount, spec } of deployed(workspace))
    if (spec.deployment === deployment) moved(workspace, mount, "");
  await restore(workspace);
}

/** The scripts of the releases in use that an import, or a crash, left without: put in again. What a
 * person paused is not known here, so no schedule is turned on. */
export async function restore(workspace: Workspace): Promise<void> {
  const releases = releasesOf(workspace);
  if (!releases) return;
  for (const { mount, spec } of deployed(workspace)) {
    const scripts = await instancesIn(workspace).of(spec.deployment).scripts(spec.release);
    if ((await releases.kept(mount.root)).version !== scripts?.version.id)
      await releases.put(mount.root, scripts ? { ...scripts, scheduled: undefined } : undefined);
  }
}

/** Whether a project is a deployment: it is not deployed again. */
export const isDeployed = ({ natures }: ProjectData) => natures.includes(BUILT_NATURE);
