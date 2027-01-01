// A version of a repository as a folder (statewalker-platform#831): `doc-ab34eh1` beside `doc`, the
// files as the commit ab34eh1 has them. It is a mount of the kind of storage `git-version`, whose
// files this half serves from the repository's objects, through the server part: nothing is copied
// or checked out, and nobody may write in it. The mount says which folder it `shows` and that it
// is read from its `.git`, so the runtime gives nobody more in it than they have there. It goes
// when it is closed, when its repository is unmounted or moved, or, unread for a day, when the runtime
// wakes or another version is opened.

import {
  Access,
  type Ctx,
  childUri,
  command,
  fail,
  type Mount,
  mountPointOf,
  nameOf,
  pathIn,
  provide,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Compare } from "@statewalker/fragment.compare/api";
import {
  type FileAction,
  FileActions,
  FileMarks,
  FileSelection,
  type FilesSpec,
  type Mark,
  ProjectChanges,
  ProjectFiles,
  StorageTypes,
  Unmount,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  comparePaths,
  type FileInfo,
  type FileStats,
  type FilesApi,
  type ListOptions,
  listInPathOrder,
  normalizePath,
  type ReadOptions,
} from "@statewalker/webrun-files";
import { CloseVersion, type CommitInfo, ID, OpenVersion, ShowHistory } from "./api.js";
import { GIT_DIR, projectNamed, projectOf, tellWritten } from "./project.js";
import { gitOf, perform, withRepo } from "./repositories.js";
import { FILES } from "./texts.js";
import type { VersionEntry } from "./work.js";

export const VERSION_BACKEND = "git-version";
/** How long a version nobody reads stays (ms). */
export const UNUSED = 24 * 60 * 60 * 1000;
/** How often a version's use is written down (ms). */
const NOTED = 60 * 60 * 1000;

/** What the mount of a version keeps: the repository's folder and the commit, not what the commit
 * says, since the runtime tells every member of its mounts. */
interface VersionSpec extends FilesSpec {
  repository: string;
  commit: string;
  /** The commit's time (ms). */
  at: number;
  /** When it was opened (ms). */
  opened: number;
}

const short = (id: string) => id.slice(0, 7);

/** The version a mount shows; undefined for any other mount. */
export function versionAt(mount: Mount): VersionSpec | undefined {
  const spec = mount.options.files as FilesSpec | undefined;
  return spec?.backend === VERSION_BACKEND ? (spec as VersionSpec) : undefined;
}

/** The versions open, of the repository at `root` when given. */
export const versionsOpen = (workspace: Workspace, root?: string) =>
  workspace.mounts().flatMap((mount) => {
    const spec = versionAt(mount);
    return spec && (!root || spec.repository === root) ? [{ mount, spec }] : [];
  });

/** The versions of `project` open as folders, those the caller sees: what the Git view shows. */
export function versionsSeen(ctx: Ctx, project: string) {
  const { workspace, caller } = ctx;
  const access = caller ? workspace.require(Access).of({ caller }) : undefined;
  return versionsOpen(workspace, projectOf(ctx, project).root).flatMap(({ mount, spec }) =>
    access?.(mount.root) === "hidden"
      ? []
      : [{ uri: mount.root, name: mount.title, id: spec.commit }],
  );
}

/** When each version was last read, as far as it was written down, per workspace by mount. */
const noted = new WeakMap<Workspace, Map<string, number>>();
function used({ workspace, name }: Mount) {
  const times = noted.get(workspace) ?? new Map<string, number>();
  noted.set(workspace, times);
  const now = Date.now();
  if (now - (times.get(name) ?? 0) < NOTED) return;
  times.set(name, now);
  gitOf(workspace)
    .used(name, now)
    .catch((e) => console.error(`${ID}: the use of ${name} was not noted:`, e));
}

const above = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";
const join = (folder: string, name: string) => `${folder === "/" ? "" : folder}/${name}`;

/** The files of a commit. What it holds never changes, so each folder is read once. */
class VersionFiles implements FilesApi {
  #mount: Mount;
  #spec: VersionSpec;
  #folders = new Map<string, readonly VersionEntry[] | undefined>();

  constructor(mount: Mount, spec: VersionSpec) {
    this.#mount = mount;
    this.#spec = spec;
  }

  #repository() {
    return projectOf(this.#mount, this.#spec.repository);
  }

  /** The entries of `folder`, undefined when the commit has no such folder; `deep`: what is below
   * it is read too, as much as one answer takes. */
  async #entries(folder: string, deep = false): Promise<readonly VersionEntry[] | undefined> {
    // (its root is listed to see whether it answers: that is no use of it)
    if (folder !== "/") used(this.#mount);
    if (!this.#folders.has(folder)) {
      // objects never change: read beside git's own operations, not in their queue
      const { folders } = await perform(this.#repository(), "folders", {
        commit: this.#spec.commit,
        path: folder.slice(1),
        deep,
      });
      this.#folders.set(folder, undefined);
      for (const [path, entries] of Object.entries(folders)) this.#folders.set(`/${path}`, entries);
    }
    return this.#folders.get(folder);
  }

  #stats({ size }: VersionEntry): FileStats {
    return size === undefined
      ? { kind: "directory" }
      : { kind: "file", size, lastModified: this.#spec.at };
  }

  async #infos(folder: string, deep = false): Promise<FileInfo[]> {
    const entries = (await this.#entries(folder, deep)) ?? [];
    return entries.map((e) => ({
      ...this.#stats(e),
      name: e.name,
      path: join(folder, e.name),
    }));
  }

  async stats(path: string): Promise<FileStats | undefined> {
    const at = normalizePath(path);
    if (at === "/") return { kind: "directory" };
    const name = at.slice(at.lastIndexOf("/") + 1);
    const entry = (await this.#entries(above(at)))?.find((e) => e.name === name);
    return entry && this.#stats(entry);
  }

  async exists(path: string) {
    return (await this.stats(path)) !== undefined;
  }

  async *list(path: string, options: ListOptions = {}): AsyncIterable<FileInfo> {
    const at = normalizePath(path);
    if (options.recursive) {
      yield* listInPathOrder(at, (folder) => this.#infos(folder, true), options);
      return;
    }
    const { after } = options;
    const infos = await this.#infos(at);
    for (const info of infos.sort((a, b) => comparePaths(a.path, b.path)))
      if (after === undefined || comparePaths(info.path, after) > 0) yield info;
  }

  async *read(path: string, options: ReadOptions = {}): AsyncIterable<Uint8Array> {
    const at = normalizePath(path);
    if ((await this.stats(at))?.kind !== "file") return;
    options.signal?.throwIfAborted();
    used(this.#mount);
    const parts: Uint8Array[] = [];
    await perform(
      this.#repository(),
      "file",
      {
        path: at.slice(1),
        version: this.#spec.commit,
        ...(options.start === undefined ? {} : { start: options.start }),
        ...(options.length === undefined ? {} : { length: options.length }),
      },
      {
        take: (part) => {
          options.signal?.throwIfAborted();
          parts.push(part);
        },
      },
    );
    yield* parts;
  }

  #refuse(): never {
    throw new AuthError(
      403,
      `${this.#mount.title} is a version of ${this.#spec.repository}: it cannot be changed`,
    );
  }
  async write() {
    this.#refuse();
  }
  async mkdir() {
    this.#refuse();
  }
  async remove(): Promise<boolean> {
    return this.#refuse();
  }
  async move(): Promise<boolean> {
    return this.#refuse();
  }
  async copy(): Promise<boolean> {
    return this.#refuse();
  }
}

/** The kind of storage of a version: only `open-version` mounts one. */
const versionStorage = () =>
  provide(StorageTypes, {
    level: "workspace",
    create: (workspace) => ({
      id: VERSION_BACKEND,
      title: "Git version",
      icon: "history",
      backend: VERSION_BACKEND,
      offered: false,
      readOnly: true,
      parameters: [],
      toSpec: (_, { spec }) => spec ?? { backend: VERSION_BACKEND },
      fromSpec: () => ({}),
      describe: (spec) => short((spec as VersionSpec).commit),
      open: (name) => {
        const mount = (workspace as Workspace).mount(name);
        const spec = versionAt(mount) as VersionSpec;
        const { folders = [], reads = [] } = mount.shows ?? {};
        // whose access it follows is what it reads
        if (folders[0] !== spec.repository || !reads.includes(childUri(spec.repository, GIT_DIR)))
          throw new Error(`${mount.title} does not say which repository it shows`);
        return new VersionFiles(mount, spec);
      },
    }),
  });

/** Where the version `id` of the repository at `root` goes: beside its folder, at a place that is
 * free. */
async function placeOf(workspace: Workspace, root: string, id: string): Promise<string> {
  const { mount, path } = workspace.resource(root);
  // (a mount point is a part of an address as it is: where a name reads otherwise there, the version
  // goes to the mount's top, under a plain name)
  const beneath = /[%#?]/.test(path) ? nameOf(root).replace(/[%#?]/g, "_") : path;
  const base = `${mount.mountPoint}${beneath ? `/${beneath}` : ""}-${short(id)}`;
  for (let n = 1; ; n++) {
    const at = mountPointOf(n > 1 ? `${base}-${n}` : base);
    if (workspace.mounts().some((m) => m.mountPoint === at)) continue;
    // a folder of that name there would be hidden
    const beside = path && pathIn(mount.root, `resource://${at}`);
    if (beside && (await mount.require(ProjectFiles).files.exists(`/${beside}`))) continue;
    return at;
  }
}

/** Opens a version of the repository `project`, or finds it open. */
async function open(ctx: Ctx, project: string, commit: CommitInfo): Promise<Mount> {
  const { workspace, runtime } = ctx;
  const { root } = projectOf(ctx, project);
  const found = versionsOpen(workspace, root).find(({ spec }) => spec.commit === commit.id);
  if (found) return found.mount;
  const mountPoint = await placeOf(workspace, root, commit.id);
  const { mount, path } = workspace.resource(root);
  const folder = path ? nameOf(root) : mount.title;
  const taken = new Set(await runtime.mountNames());
  let name = `git-${commit.id.slice(0, 12)}`;
  for (let n = 2; taken.has(name); n++) name = `git-${commit.id.slice(0, 12)}-${n}`;
  const files: VersionSpec = {
    backend: VERSION_BACKEND,
    type: VERSION_BACKEND,
    repository: root,
    commit: commit.id,
    at: commit.at,
    opened: Date.now(),
  };
  await runtime.addMount({
    name,
    title: `${folder}${mountPoint.slice(mountPoint.lastIndexOf(short(commit.id)) - 1)}`,
    mountPoint,
    shows: { folders: [root], reads: [childUri(root, GIT_DIR)] },
    files,
  });
  return workspace.mount(name);
}

/** Closes the versions nobody read for `UNUSED`, but not the mount `kept`. */
async function closeUnused(ctx: Ctx, kept?: string) {
  const { workspace, runtime } = ctx;
  if (!versionsOpen(workspace).length) return;
  const now = Date.now();
  const times = await gitOf(workspace).usedAt();
  for (const { mount, spec } of versionsOpen(workspace))
    if (mount.name !== kept && now - Math.max(spec.opened, times[mount.name] ?? 0) > UNUSED)
      await runtime.run(Unmount, { name: mount.name, confirm: false });
}

/** Closes the versions whose repository is gone, after a change of `uris`: its folder, or one above
 * it, was moved or deleted. */
async function closeLeft({ workspace, runtime }: Ctx, uris: readonly string[]) {
  for (const { mount, spec } of versionsOpen(workspace)) {
    const git = childUri(spec.repository, GIT_DIR);
    if (!uris.some((uri) => pathIn(uri, git) !== undefined)) continue;
    const { mount: holder, path } = workspace.resource(git);
    if (!(await holder.require(ProjectFiles).files.exists(`/${path}`)))
      await runtime.run(Unmount, { name: mount.name, confirm: false });
  }
}

/** As the runtime's own work: the unused versions are closed when it wakes (and `open-version` does
 * it too), those of a repository that leaves then. No timer: one would keep the runtime awake, and
 * a host that ends its process from ending. */
export function closingVersions(ctx: Ctx): () => void {
  const said = (e: unknown) => console.error(`${ID}: the versions to close were not closed:`, e);
  void closeUnused(ctx).catch(said);
  // (one batch after the other: two would close the same version)
  let last: Promise<void> = Promise.resolve();
  return ctx.workspace.require(ProjectChanges).subscribe(({ uris }) => {
    if (versionsOpen(ctx.workspace).length)
      last = last.then(() => closeLeft(ctx, uris)).catch(said);
  });
}

const selectionOf = (ctx: Ctx) => ctx.workspace.getFor(FileSelection, ctx.caller);

const versionCommands = () => [
  command(OpenVersion, async (ctx, { project: name, version }) => {
    const project = await projectNamed(ctx, name);
    const { commit } = await withRepo(ctx, project, "read", (repo) =>
      repo.run("version", { version }),
    );
    if (!commit) return fail(OpenVersion, "unknown-version", { project, version });
    const mount = await open(ctx, project, commit);
    used(mount);
    await closeUnused(ctx, mount.name);
    await selectionOf(ctx)?.refresh();
    const explorer = await selectionOf(ctx)?.reveal(mount.root);
    // the explorer may be behind the Git view, where it was asked for
    if (explorer && ctx.caller && ctx.workspace.registry.has(Workbench.id))
      ctx.get(Workbench).focus(explorer, {
        user: ctx.runtime.principal({ caller: ctx.caller }).user,
        ...(ctx.page ? { page: ctx.page } : {}),
      });
    tellWritten(projectOf(ctx, project)); // the Git views tell which versions are open
    return { uri: mount.root, name: mount.title, id: commit.id };
  }),
  command(CloseVersion, async (ctx, { uri }) => {
    ctx.get(Access).assert(uri, "read", ctx);
    const { mount } = ctx.workspace.resource(uri);
    const spec = versionAt(mount);
    if (!spec) return fail(CloseVersion, "not-a-version", { uri });
    await ctx.runtime.run(Unmount, { name: mount.name, confirm: false });
    tellWritten(projectOf(ctx, spec.repository));
    return { uri: mount.root };
  }),
];

type Say = (key: keyof typeof FILES, args?: Record<string, unknown>) => string;
async function sayIn(workspace: Workspace): Promise<Say> {
  const t = await workspace.require(L10n).translator(ID);
  return (key, args) => t(key, FILES[key], args);
}

/** The version `uri` is in, and its path there. */
function inVersion(workspace: Workspace, uri: string) {
  const { mount, path } = workspace.resource(uri);
  const spec = versionAt(mount);
  return spec && { mount, spec, path };
}

/** What a project is called in the commands: a mount's name, or its folder's URI. */
function projectAt(workspace: Workspace, root: string) {
  const { mount, path } = workspace.resource(root);
  return path ? root : mount.name;
}

const commits = new WeakMap<Workspace, Map<string, CommitInfo>>();
/** The commit of a version, from its repository; undefined when that does not answer. */
async function commitOf(workspace: Workspace, { repository, commit }: VersionSpec) {
  const known = commits.get(workspace) ?? new Map<string, CommitInfo>();
  commits.set(workspace, known);
  const found = known.get(commit);
  if (found) return found;
  try {
    const repo = projectOf({ workspace }, repository);
    const info = (await perform(repo, "version", { version: commit })).commit;
    if (info) known.set(commit, info);
    return info;
  } catch {
    return undefined;
  }
}

/** On a version's folder: which commit it is, and the way to close it. */
const versionMarks = () =>
  provide(FileMarks, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris) {
        const out: Record<string, Mark[]> = {};
        for (const uri of uris) {
          const its = inVersion(workspace, uri);
          if (!its || its.path) continue;
          const { spec, mount } = its;
          const say = await sayIn(workspace);
          const commit = await commitOf(workspace, spec);
          out[uri] = [
            {
              icon: "git-commit",
              title: say("version.title", { commit: short(spec.commit) }),
              lines: [
                { title: say("version.commit"), value: spec.commit },
                ...(commit
                  ? [
                      {
                        title: say("version.message"),
                        value: commit.message.split("\n")[0] ?? "",
                      },
                      { title: say("version.author"), value: commit.author },
                    ]
                  : []),
                { title: say("mark.at"), time: spec.at },
              ],
              actions: [
                {
                  title: say("version.close"),
                  command: CloseVersion.id,
                  args: { uri: mount.root },
                },
              ],
            },
          ];
        }
        return out;
      },
    }),
  });

/** On a version's folder and files: compare a file with the one of now, show the repository, close
 * the version. */
const versionActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris) {
        const [uri = ""] = uris;
        const its = uris.length === 1 ? inVersion(workspace, uri) : undefined;
        if (!its) return [];
        const { mount, spec, path } = its;
        const say = await sayIn(workspace);
        const submenu = { title: say("action.menu"), icon: "git-branch" };
        const out: FileAction[] = [];
        const kind = path && (await mount.require(ProjectFiles).files.stats(`/${path}`))?.kind;
        if (kind === "file" && workspace.registry.command(Compare.id))
          out.push({
            title: say("version.compare"),
            icon: "file-diff",
            command: Compare.id,
            args: {
              before: { uri, label: short(spec.commit) },
              after: { uri: childUri(spec.repository, path) },
            },
            group: "versions",
            submenu,
          });
        out.push(
          {
            title: say("action.show"),
            icon: "git-branch",
            command: ShowHistory.id,
            args: { project: projectAt(workspace, spec.repository), panel: true },
            group: "versions",
            submenu,
          },
          {
            title: say("version.close"),
            icon: "x",
            command: CloseVersion.id,
            args: { uri: mount.root },
            group: "versions",
            submenu,
          },
        );
        return out;
      },
    }),
  });

export const versionFolders = () => [
  versionStorage(),
  ...versionCommands(),
  versionMarks(),
  versionActions(),
];
