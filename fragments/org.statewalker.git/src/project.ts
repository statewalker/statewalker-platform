// A project as a caller may reach its repository (statewalker/statewalker-root#858), in the runtime
// half: the project's FilesApi (system.files' `ProjectFiles`) rooted at the project, its `.git` at
// `<root>/.git`. The repository itself is opened by the server part (./work.ts), which holds
// webrun-vcs; what a caller may do is decided here, before and after it works
// (./repositories.ts).
//
// Access (the access ADR, amended by #858): the caller must reach `<root>/.git` for what the
// command does (read, or write): a hidden `.git` is a 404 and a read-only one a 403. The fragment's
// default rule hides it from agents, whose file tools never see it. The commands that tell the
// history, and a commit their person allowed, are open to them all the same (`open`), unless a rule
// of the owner's closes `.git`. What a command reports is only what the caller sees: paths they
// may not see are dropped. A command that changes the working tree or the index (commit, restore,
// switch, pull) acts on the whole project, so it is refused (403) while the project holds an
// entry the caller may not write, as moving a folder is (`system.files`' ops).
//
// One operation at a time per project: they share the index.

import {
  Access,
  CommandFailure,
  type CommandScope,
  childUri,
  fail,
  type Mount,
  Projects,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { GetStatus } from "./api.js";

// The declared errors these helpers end with (`unknown-project`, `not-a-repository`, `refused`):
// every command on a project's repository declares them (api.ts), so `fail` names them through one
// token of those; the runtime answers them as the command run's own.

export const GIT_DIR = ".git";

/**
 * A project as the git fragment works on it (statewalker-root#857's projects): a mount, named by
 * its name (`notes`), or a project's folder inside a mount, named by its URI
 * (`resource://work/apps/site`: a folder with `.project/manifest.json`, or any folder). Its `.git`
 * is at its folder's root.
 */
export interface GitProject {
  /** What the caller named it: a mount's name or the folder's URI. */
  name: string;
  /** Its folder's URI (`resource://<mount>[/<path>]`). */
  root: string;
  /** Its folder's files, `/` its folder. */
  files: FilesApi;
  workspace: Workspace;
  /** The mount it is in. */
  mount: Mount;
  /** Whose call it is worked on for, if anybody's: what git writes there is theirs. */
  caller?: string;
}

type Written = (workspace: Workspace, root: string) => void;
const written = new Set<Written>();
/** Hears that git wrote in the repository of the project at `root`: its index, refs or working
 * tree. The change stream tells of the project's files only. */
export function onRepositoryWritten(listener: Written) {
  written.add(listener);
}
export const tellWritten = (project: GitProject) => {
  for (const listener of written) listener(project.workspace, project.root);
};

const queues = new WeakMap<Workspace, Map<string, Promise<unknown>>>();

/** Runs `fn` after every earlier operation on `project`'s repository (and its checkpoints, which
 * write the same working tree) has settled. */
export function serial<T>(workspace: Workspace, project: string, fn: () => Promise<T>): Promise<T> {
  let byProject = queues.get(workspace);
  if (!byProject) {
    byProject = new Map();
    queues.set(workspace, byProject);
  }
  const before = byProject.get(project) ?? Promise.resolve();
  const run = before.then(fn, fn);
  byProject.set(
    project,
    run.catch(() => {}),
  );
  return run;
}

/** The project a command names, a mount's name or a folder's URI; the declared error
 * `unknown-project` for an unknown one. */
export function projectOf(at: { workspace: Workspace; caller?: string }, name: string): GitProject {
  if (typeof name !== "string" || !name) throw new Error("A project's name is needed");
  try {
    return { ...projectIn(at.workspace, name), ...(at.caller ? { caller: at.caller } : {}) };
  } catch (e) {
    if (e instanceof AuthError || e instanceof CommandFailure) throw e;
    return fail(GetStatus, "unknown-project", { project: name });
  }
}

/** What a command names a project by, as `projectOf` takes it: a project's own name ("web", as its
 * manifest or its folder gives it, and as the builds and the scripts take it) is its folder's URI,
 * among the projects its caller sees. A mount's name and an address stay as they are, and so does a
 * name that no project has, or several. */
export async function projectNamed(
  { workspace, caller }: Pick<CommandScope, "workspace" | "caller">,
  name: string,
): Promise<string> {
  if (/^resource:\/\//.test(name) || workspace.mounts().some((m) => m.name === name)) return name;
  if (!workspace.registry.has(Projects.id)) return name;
  const all = await workspace.require(Projects).list(caller ? { caller } : {});
  const [found, ...others] = all.filter((p) => p.name === name);
  return found && !others.length ? found.uri : name;
}

function projectIn(workspace: Workspace, name: string): GitProject {
  if (!/^resource:\/\//.test(name)) {
    const mount = workspace.mount(name);
    return {
      name,
      root: mount.root,
      files: mount.require(ProjectFiles).files,
      workspace,
      mount,
    };
  }
  const resource = workspace.resource(name.replace(/\/+$/, ""));
  const mount = resource.mount;
  const files = mount.require(ProjectFiles).files;
  return resource.path
    ? {
        name,
        root: resource.uri,
        files: new CompositeFilesApi(files, `/${resource.path}`),
        workspace,
        mount,
      }
    : { name, root: mount.root, files, workspace, mount };
}

/** The caller's access over the project: a predicate of what they see, and a check that the
 * repository's `.git` is theirs to `need`. Without a caller (the runtime's own work), all. */
export function accessOf(scope: Pick<CommandScope, "workspace" | "caller">, project: GitProject) {
  const caller = scope.caller;
  const access = caller ? scope.workspace.require(Access).of({ caller }) : undefined;
  const uriOf = (path: string) => childUri(project.root, path);
  const visible = (path: string) => access?.(uriOf(path)) !== "hidden";
  /** Whether the folder `path` holds a file they see, at any depth. */
  const holdsVisible = async (path: string): Promise<boolean> => {
    const folders: string[] = [];
    for await (const { name, kind } of project.files.list(`/${path}`)) {
      const at = `${path}/${name}`;
      if (name === GIT_DIR || !visible(at)) continue;
      if (kind === "file") return true;
      folders.push(at);
    }
    for (const at of folders) if (await holdsVisible(at)) return true;
    return false;
  };
  return {
    visible,
    /** Whether they may be told of an entry of git's status: one they see. A new folder is one
     * entry, "docs/", whatever it holds: only when a file in it is theirs to see. */
    tells: async (path: string) =>
      !access ||
      (visible(path.replace(/\/$/, "")) &&
        (!path.endsWith("/") || (await holdsVisible(path.slice(0, -1))))),
    writable: (path: string) => {
      if (!access) return true;
      const at = access(uriOf(path));
      return at === "write" || at === "admin";
    },
    /** Throws unless the caller may `need` at the project's `path` (404 hidden, 403 read-only). */
    assert(path: string, need: "read" | "write") {
      if (caller) scope.workspace.require(Access).assert(uriOf(path), need, { caller });
    },
    /** Throws unless the repository is theirs to `need`; `open`: also where only a fragment's
     * default rule hides it, as for agents. */
    assertGit(need: "read" | "write", open = false) {
      if (!caller) return;
      const all = scope.workspace.require(Access);
      const git = uriOf(GIT_DIR);
      if (open && access?.(git) === "hidden" && visible("")) {
        const at = all.of({ caller, defaults: false })(git);
        if (at === "read" && need === "write") throw new AuthError(403, `You may only read ${git}`);
        if (at !== "hidden") return;
      }
      all.assert(git, need, { caller });
    },
  };
}

/** Refuses (403) unless every entry of the project outside `.git` is the caller's to write. */
export async function assertWholeWritable(
  project: GitProject,
  writable: (path: string) => boolean,
) {
  if (!writable("")) throw new AuthError(403, `You may not change ${project.name}`);
  for await (const e of project.files.list("/", { recursive: true })) {
    const path = e.path.replace(/^\/+/, "");
    if (path === GIT_DIR || path.startsWith(`${GIT_DIR}/`)) continue;
    if (!writable(path))
      throw new AuthError(403, `${project.name} holds entries you may not change`);
  }
}

/** Refuses (403) unless every entry of the project outside `.git` is the scope's caller's to
 * write. */
export async function withProjectTree(scope: CommandScope, project: GitProject) {
  await assertWholeWritable(project, accessOf(scope, project).writable);
}
