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

import { AuthError } from "@statewalker/core.access";
import { Access, type CommandScope, type Project, type Workspace } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { Git, type GitOptions } from "@statewalker/vcs-commands";
import { createGitFilesBackend, openGitLinkedWorktrees } from "@statewalker/vcs-store-files";
import type { FilesApi } from "@statewalker/webrun-files";

export const GIT_DIR = ".git";

export interface Repo {
  git: Git;
  files: FilesApi;
  project: Project;
  /** Whether the caller sees a path of the project ("src/a.ts"). */
  visible(path: string): boolean;
}

const queues = new WeakMap<Workspace, Map<string, Promise<unknown>>>();

/** Runs `fn` after every earlier operation on `project`'s repository has settled. */
function serial<T>(workspace: Workspace, project: string, fn: () => Promise<T>): Promise<T> {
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

/** The project a command names; an Error for an unknown one. */
export function projectOf(scope: CommandScope, name: string): Project {
  if (typeof name !== "string" || !name) throw new Error("A project's name is needed");
  return scope.workspace.project(name);
}

/** The caller's access over the project: a predicate of what they see, and a check that the
 * repository's `.git` is theirs to `need`. Without a caller (the runtime's own work), all. */
export function accessOf(scope: CommandScope, project: Project) {
  const caller = scope.caller;
  const access = caller ? scope.workspace.require(Access).of({ caller }) : undefined;
  const uriOf = (path: string) => (path ? `${project.root}/${path}` : project.root);
  return {
    visible: (path: string) => access?.(uriOf(path)) !== "hidden",
    writable: (path: string) => {
      if (!access) return true;
      const at = access(uriOf(path));
      return at === "write" || at === "admin";
    },
    assertGit(need: "read" | "write") {
      if (caller) scope.workspace.require(Access).assert(uriOf(GIT_DIR), need, { caller });
    },
  };
}

/** Refuses (403) while the project holds an entry outside `.git` the caller may not write. */
async function assertWholeWritable(
  files: FilesApi,
  project: Project,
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

/** Opens the repository the project's `.git` holds, as git's own layout. */
export async function openRepository(
  files: FilesApi,
  name = "the project",
  options: GitOptions = {},
): Promise<Git> {
  if (!(await files.exists(`/${GIT_DIR}/HEAD`)))
    throw new Error(`${name} is not a repository (git init)`);
  const { history } = await createGitFilesBackend({ files, gitDir: GIT_DIR });
  await history.initialize();
  const worktrees = await openGitLinkedWorktrees({ files, gitDir: GIT_DIR, history });
  return Git.fromWorkingCopy(await worktrees.openCurrent(), options);
}

/**
 * Runs `fn` on `name`'s repository for the scope's caller: `read` checks `.git` may be read;
 * `write` that it may be written; `tree` (a change to the working tree or the index) that, and
 * that every entry of the project may be written.
 */
export async function withRepo<T>(
  scope: CommandScope,
  name: string,
  need: "read" | "write" | "tree",
  fn: (repo: Repo) => Promise<T>,
  options: GitOptions = {},
): Promise<T> {
  const project = projectOf(scope, name);
  const { files } = project.require(ProjectFiles);
  const access = accessOf(scope, project);
  access.assertGit(need === "read" ? "read" : "write");
  return serial(scope.workspace, project.name, async () => {
    if (need === "tree") await assertWholeWritable(files, project, access.writable);
    const git = await openRepository(files, project.name, options);
    try {
      return await fn({ git, files, project, visible: access.visible });
    } finally {
      await git.close?.();
    }
  });
}

/** `git init` in the project (or reopening the one there): whether it was created. */
export async function initRepository(
  scope: CommandScope,
  name: string,
  branch = "main",
): Promise<{ created: boolean }> {
  const project = projectOf(scope, name);
  const { files } = project.require(ProjectFiles);
  accessOf(scope, project).assertGit("write");
  return serial(scope.workspace, project.name, async () => {
    if (await files.exists(`/${GIT_DIR}/HEAD`)) return { created: false };
    const result = await Git.init()
      .setFilesApi(files)
      .setWorktree(true)
      .setInitialBranch(branch)
      .call();
    await result.git.close?.();
    return { created: true };
  });
}
