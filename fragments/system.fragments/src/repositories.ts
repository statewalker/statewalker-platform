// The repositories as the runtime half uses them: which there are, in the order they are asked,
// their folders lent to the server part as the caller may read them, and what they answered.

import {
  adapter,
  type Ctx,
  declare,
  fail,
  type ServerOf,
  Settings,
  type Workspace,
} from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import { ID, type Place, REPOSITORIES, RemoveRepository, type RepositoryProblem } from "./api.js";
import { FILES, type Outcome, type RepositoriesApi, type Source } from "./halves.js";
import { isRemote, type Release, type Shelf } from "./names.js";

const Work = declare(ID).adapter<RepositoriesApi>("work");
/** The fragment's own way to its server part, as the runtime: what the caller may do is decided
 * before. */
export const repositoriesWork = () =>
  adapter<RepositoriesApi, ServerOf<RepositoriesApi>>(Work, (f) => f.asRuntime().server);
export const workOf = (workspace: Workspace): RepositoriesApi =>
  workspace.requireFor(Work, undefined);

// ---- folders, lent -------------------------------------------------------------------------------

const loans = new Map<string, FilesRpcServer>();

/** Lends `files` to the server part while `use` runs. */
export async function lend<T>(files: FilesApi, use: (token: string) => Promise<T>): Promise<T> {
  const token = crypto.randomUUID();
  const rpc = newFilesRpcServer({ fs: files });
  loans.set(token, rpc);
  try {
    return await use(token);
  } finally {
    loans.delete(token);
    await rpc.close();
  }
}

/** The runtime half's answer (`answer` of `defineFragment`) to what the server part asks. */
export async function answerLent(op: string, args: unknown[]): Promise<unknown> {
  const [token, method, values] = args as [string, keyof FilesRpc, unknown[]];
  const rpc = op === FILES ? loans.get(token) : undefined;
  if (!rpc) throw new Error("Nothing is lent");
  return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...values);
}

/** The folder `uri` of any storage mounted here, as the caller may reach it. */
export function folderOf(ctx: Pick<Ctx, "workspace" | "caller">, uri: string): FilesApi {
  const resource = ctx.workspace.resource(uri.replace(/\/+$/, ""));
  const project = resource.mount.require(ProjectFiles);
  const files = ctx.caller ? project.as(ctx.caller) : project.files;
  return resource.path ? new CompositeFilesApi(files, `/${resource.path}`) : files;
}

// ---- which there are -------------------------------------------------------------------------------

const KEY = `${ID}/${REPOSITORIES}`;

const listed = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((uri): uri is string => typeof uri === "string") : [];

/** In the order they are asked: the workspace's, the owner's, the application's. */
export async function placesOf(ctx: Ctx): Promise<Place[]> {
  const settings = await ctx.get(Settings).inspect(KEY);
  const lists = {
    workspace: await workOf(ctx.workspace).places(),
    user: listed(settings.user),
    application: listed(settings.application),
  };
  const places = (["workspace", "user", "application"] as const).flatMap((scope) =>
    lists[scope].map((uri) => ({ uri, scope })),
  );
  return places.filter(({ uri }, i) => places.findIndex((p) => p.uri === uri) === i);
}

/** Changes the owner's own list, which holds in all their workspaces. */
async function setOwners(ctx: Ctx, change: (uris: string[]) => string[]) {
  const settings = ctx.get(Settings);
  const uris = change(listed((await settings.inspect(KEY)).user));
  const options = ctx.caller ? { caller: ctx.caller } : {};
  await settings.set(KEY, uris.length ? uris : null, "user", options);
}

/** Adds `uri` to its scope's list, or moves it there. */
export async function addPlace(
  ctx: Ctx,
  uri: string,
  scope: "workspace" | "user",
  first: boolean,
): Promise<Place[]> {
  if (scope === "workspace") await workOf(ctx.workspace).addPlace(uri, first);
  else
    await setOwners(ctx, (uris) => {
      const others = uris.filter((u) => u !== uri);
      return first ? [uri, ...others] : [...others, uri];
    });
  return placesOf(ctx);
}

export async function removePlace(ctx: Ctx, uri: string): Promise<Place[]> {
  const its = (await placesOf(ctx)).some((p) => p.uri === uri && p.scope !== "application");
  if (!its) return fail(RemoveRepository, "not-found", { uri });
  await workOf(ctx.workspace).removePlace(uri);
  if (listed((await ctx.get(Settings).inspect(KEY)).user).includes(uri))
    await setOwners(ctx, (uris) => uris.filter((u) => u !== uri));
  await workOf(ctx.workspace).forget(uri);
  recent.get(ctx.workspace)?.delete(uri);
  return placesOf(ctx);
}

// ---- what they hold --------------------------------------------------------------------------------

/** How long what a URL answered is used again, so that an install reads what its plan read. */
const RECENT = 60_000;
type Kept = { at: number; shelf: Promise<Shelf> };
const recent = new WeakMap<Workspace, Map<string, Kept>>();

export const lent = <T>(outcome: Outcome<T>): T => {
  if ("failure" in outcome) throw new Error(outcome.failure);
  return outcome.value;
};

/** The repositories read for one command, as its caller. */
export class Repositories {
  /** What was passed over, and why. */
  readonly problems: RepositoryProblem[] = [];
  readonly #shelves = new Map<string, Promise<Shelf | undefined>>();
  readonly #ctx: Ctx;

  constructor(ctx: Ctx) {
    this.#ctx = ctx;
  }

  async #with<T>(uri: string, use: (source: Source) => Promise<Outcome<T>>): Promise<T> {
    if (isRemote(uri)) return lent(await use({ uri }));
    return lend(folderOf(this.#ctx, uri), async (files) => lent(await use({ uri, files })));
  }

  #read(uri: string): Promise<Shelf> {
    const work = workOf(this.#ctx.workspace);
    const read = () => this.#with(uri, (source) => work.shelf(source));
    // a folder is read each time: who asks may see another part of it
    if (!isRemote(uri)) return read();
    const kept = recent.get(this.#ctx.workspace) ?? new Map<string, Kept>();
    recent.set(this.#ctx.workspace, kept);
    const now = kept.get(uri);
    if (now && Date.now() - now.at < RECENT) return now.shelf;
    const shelf = read();
    kept.set(uri, { at: Date.now(), shelf });
    shelf.catch(() => kept.delete(uri));
    return shelf;
  }

  /** What the repository `uri` holds; undefined when it can't be read, which `problems` tells. */
  shelf(uri: string): Promise<Shelf | undefined> {
    let shelf = this.#shelves.get(uri);
    if (!shelf) {
      shelf = this.#read(uri).then(
        (s) => {
          for (const { at, message } of s.problems)
            this.problems.push({ repository: at ? `${uri}/${at}` : uri, message });
          return s;
        },
        (e: unknown) => {
          this.problems.push({ repository: uri, message: (e as Error).message });
          return undefined;
        },
      );
      this.#shelves.set(uri, shelf);
    }
    return shelf;
  }

  file(uri: string, release: Release, name: string): Promise<string> {
    const work = workOf(this.#ctx.workspace);
    return this.#with(uri, (source) => work.file(source, release, name));
  }

  /** Copies `release` of the folder `uri` to the folder `to`, as it is. */
  async publish(uri: string, release: Release, to: string) {
    const work = workOf(this.#ctx.workspace);
    const { id, version, commit } = await lend(folderOf(this.#ctx, to), (target) =>
      this.#with(uri, (source) => work.publish(source, release, target)),
    );
    return { id, version, commit };
  }
}
