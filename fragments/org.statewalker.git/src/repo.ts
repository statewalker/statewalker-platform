// A project's repository as a caller may reach it (statewalker/statewalker-root#858): the
// project's FilesApi (system.files' `ProjectFiles`) rooted at the project, its `.git` at
// `<root>/.git`, opened on webrun-vcs as git's own layout (vcs-store-files reads and writes loose
// objects, packs, refs and the binary index as the git CLI does).
//
// Access (the access ADR, amended by #858): the caller must reach `<root>/.git` for what the
// command does (read, or write), so a hidden `.git` (agents, by the fragment's default rule) is a
// 404 and a read-only one a 403. What a command reports is only what the caller sees: paths they
// may not see are dropped. A command that changes the working tree or the index (commit, restore,
// switch, pull) acts on the whole project, so it is refused (403) while the project holds an
// entry the caller may not write, as moving a folder is (`system.files`' ops).
//
// One operation at a time per project: they share the index.

import {
  Access,
  CommandFailure,
  type CommandScope,
  fail,
  type Mount,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { ProjectFiles } from "@statewalker/system.files/api";
import { Git, type GitOptions } from "@statewalker/vcs-commands";
import { createGitFilesBackend, openGitLinkedWorktrees } from "@statewalker/vcs-store-files";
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
}

export interface Repo {
  git: Git;
  files: FilesApi;
  project: GitProject;
  /** Whether the caller sees a path of the project ("src/a.ts"). */
  visible(path: string): boolean;
  /** Whether the caller may be told of an entry of git's status (`accessOf`). */
  tells(path: string): Promise<boolean>;
}

type Written = (workspace: Workspace, root: string) => void;
const written = new Set<Written>();
/** Hears that git wrote in the repository of the project at `root`: its index, refs or working
 * tree. The change stream tells of the project's files only. */
export function onRepositoryWritten(listener: Written) {
  written.add(listener);
}
const tellWritten = (project: GitProject) => {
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
export function projectOf(at: { workspace: Workspace }, name: string): GitProject {
  if (typeof name !== "string" || !name) throw new Error("A project's name is needed");
  try {
    return projectIn(at.workspace, name);
  } catch (e) {
    if (e instanceof AuthError || e instanceof CommandFailure) throw e;
    return fail(GetStatus, "unknown-project", { project: name });
  }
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
  const uriOf = (path: string) => (path ? `${project.root}/${path}` : project.root);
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
    assertGit(need: "read" | "write") {
      if (caller) scope.workspace.require(Access).assert(uriOf(GIT_DIR), need, { caller });
    },
  };
}

/** Refuses (403) while the project holds an entry outside `.git` the caller may not write. */
async function assertWholeWritable(
  files: FilesApi,
  project: GitProject,
  writable: (path: string) => boolean,
) {
  if (!writable("")) throw new AuthError(403, `You may not change ${project.name}`);
  for await (const e of files.list("/", { recursive: true })) {
    const path = e.path.replace(/^\/+/, "");
    if (path === GIT_DIR || path.startsWith(`${GIT_DIR}/`)) continue;
    if (!writable(path))
      throw new AuthError(403, `${project.name} holds entries you may not change`);
  }
}

/** Refuses (403) unless every entry of the project outside `.git` is the caller's to write. */
export async function withProjectTree(scope: CommandScope, project: GitProject) {
  await assertWholeWritable(project.files, project, accessOf(scope, project).writable);
}

/** Opens the repository the project's `.git` holds, as git's own layout. */
export async function openRepository(
  files: FilesApi,
  name = "the project",
  options: GitOptions = {},
  gitDir = GIT_DIR,
): Promise<Git> {
  if (!(await files.exists(`/${gitDir}/HEAD`)))
    fail(GetStatus, "not-a-repository", { project: name });
  const { history } = await createGitFilesBackend({ files, gitDir });
  await history.initialize();
  // a git directory not named `.git` (the checkpoints') has the FilesApi's root as its working
  // tree, as `core.worktree` would say
  const worktrees = await openGitLinkedWorktrees({
    files,
    gitDir,
    history,
    ...(gitDir === GIT_DIR ? {} : { currentWorkTree: "/" }),
  });
  return Git.fromWorkingCopy(await worktrees.openCurrent(), options);
}

/**
 * Runs `fn` on `name`'s repository for the scope's caller: `read` checks `.git` may be read;
 * `write` that it may be written; `tree` (a change to the working tree or the index) that, and
 * that every entry of the project may be written.
 */
export async function withRepo<T>(
  scope: Pick<CommandScope, "workspace" | "caller">,
  name: string,
  need: "read" | "write" | "tree",
  fn: (repo: Repo) => Promise<T>,
  options: GitOptions = {},
): Promise<T> {
  const project = projectOf(scope, name);
  const { files } = project;
  const access = accessOf(scope, project);
  access.assertGit(need === "read" ? "read" : "write");
  return serial(scope.workspace, project.root, async () => {
    if (need === "tree") await assertWholeWritable(files, project, access.writable);
    const git = await openRepository(files, project.name, options);
    try {
      return await fn({ git, files, project, visible: access.visible, tells: access.tells });
    } catch (e) {
      throw refusal(e, project.name);
    } finally {
      await git.close?.();
      // refused or not: a pull that ends in a conflict wrote too
      if (need !== "read") tellWritten(project);
    }
  });
}

/** What git refused (a branch that exists, a conflict, an unknown ref) as the declared error
 * `refused`, its reason git's message; a refusal of access, a declared error and a bug (a
 * `TypeError`, …) as they are. */
export function refusal(e: unknown, project: string): unknown {
  const bug =
    e instanceof TypeError ||
    e instanceof ReferenceError ||
    e instanceof RangeError ||
    e instanceof SyntaxError;
  if (!(e instanceof Error) || bug || e instanceof AuthError || e instanceof CommandFailure)
    return e;
  try {
    return fail(GetStatus, "refused", { project, reason: e.message });
  } catch (failure) {
    return failure;
  }
}

/** `git init` in the project (or reopening the one there): whether it was created. */
export async function initRepository(
  scope: CommandScope,
  name: string,
  branch = "main",
): Promise<{ created: boolean }> {
  const project = projectOf(scope, name);
  const { files } = project;
  accessOf(scope, project).assertGit("write");
  return serial(scope.workspace, project.root, async () => {
    if (await files.exists(`/${GIT_DIR}/HEAD`)) return { created: false };
    const result = await Git.init()
      .setFilesApi(files)
      .setWorktree(true)
      .setInitialBranch(branch)
      .call();
    await result.git.close?.();
    tellWritten(project);
    return { created: true };
  });
}
