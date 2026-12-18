// The git commands (statewalker/statewalker-root#858): for the view's buttons, the menus, agents
// (MCP) and the JSON API alike. Each opens its project's repository for the caller (`withRepo`):
// `.git` must be theirs to reach, a change to the working tree needs the whole project writable,
// and what they read is only what they see.

import { type CommandScope, command, menu } from "@statewalker/core.kernel";
import type { Git } from "@statewalker/vcs-commands";
import {
  type Branches,
  Commit,
  type CommitInfo,
  CreateBranch,
  DeleteBranch,
  Diff,
  type FileState,
  GetStatus,
  Init,
  ListBranches,
  Log,
  Restore,
  ShowHistory,
  type Status,
  type StatusEntry,
  Switch,
} from "./api.js";
import { initRepository, projectOf, type Repo, withRepo } from "./repo.js";
import { showHistory } from "./views.js";

/** The caller's user; none for the runtime's own work. */
const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

const STATES: readonly FileState[] = [
  "conflicting",
  "added",
  "changed",
  "removed",
  "modified",
  "missing",
  "untracked",
];

const short = (ref: string | undefined) => ref?.replace(/^refs\/heads\//, "") || undefined;
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const clean = (path: string) => path.replace(/^\/+/, "");

/** The current branch's short name and HEAD's commit (none before the first commit). */
async function headOf(git: Git): Promise<{ branch?: string; head?: string }> {
  const wc = git.workingCopy;
  const branch = short(await wc.getCurrentBranch());
  const head = await wc.getHead();
  return { ...(branch ? { branch } : {}), ...(head ? { head } : {}) };
}

/** The status, without what the caller may not see. */
export async function statusOf({ git, visible }: Repo): Promise<Status> {
  const s = await git.status().call();
  const seen = new Set<string>();
  const entries: StatusEntry[] = [];
  for (const state of STATES)
    for (const path of (s as unknown as Record<FileState, Set<string>>)[state] ?? []) {
      if (seen.has(path) || !visible(path)) continue;
      seen.add(path);
      entries.push({ path, state });
    }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return { ...(await headOf(git)), clean: entries.length === 0, entries };
}

/** Unified diff text split by file, without the files the caller may not see. */
export function visibleDiff(text: string, visible: (path: string) => boolean): string {
  const parts = text.split(/(?=^diff --git )/m);
  return parts
    .filter((part) => {
      const m = /^diff --git a\/(.+?) b\/(.+)$/m.exec(part);
      return !m || (visible(m[1] ?? "") && visible(m[2] ?? ""));
    })
    .join("");
}

/** Every change staged (`git add -A`), or only `paths`. */
async function stage(git: Git, paths: string[]) {
  const patterns = paths.length ? paths : ["."];
  const add = git.add();
  for (const p of patterns) add.addFilepattern(p);
  await add.call();
  const update = git.add().setUpdate(true);
  for (const p of patterns) update.addFilepattern(p);
  await update.call();
}

export async function logOf({ git }: Repo, max = 50, path?: string): Promise<CommitInfo[]> {
  const commits: CommitInfo[] = [];
  const log = git.log().setMaxCount(Math.max(1, Math.min(Number(max) || 50, 1000)));
  if (path) log.addPath(clean(path));
  try {
    for await (const c of await log.call())
      commits.push({
        id: c.id,
        message: c.message,
        author: c.author.name,
        email: c.author.email,
        at: c.author.timestamp * 1000,
        parents: [...c.parents],
      });
  } catch (e) {
    // no commit yet: an empty history
    if (!(await git.workingCopy.getHead())) return [];
    throw e;
  }
  return commits;
}

export async function branchesOf({ git }: Repo): Promise<Branches> {
  const refs = await git.branchList().call();
  const branches = refs.map((r) => short(r.name) ?? r.name).sort();
  const { branch } = await headOf(git);
  return { ...(branch ? { current: branch } : {}), branches };
}

/** Who authors a commit: the arguments, else the caller's user (an address of no mailbox). */
function authorOf(scope: CommandScope, author?: string, email?: string) {
  const user = scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : "runtime";
  const name = String(author || user || "runtime");
  return { name, email: String(email || `${name}@users.noreply.statewalker`) };
}

/** After the working tree changed: its resources' views recompute. */
export function changed(repo: Repo, paths: Iterable<string>) {
  for (const path of paths) repo.project.workspace.changed(`${repo.project.root}/${clean(path)}`);
}

/** The paths that differ between two commits (or HEAD and the working tree's before-state). */
async function changedBetween(git: Git, from?: string, to?: string): Promise<string[]> {
  if (!from || !to || from === to) return [];
  const entries = await git.diff().setOldTree(from).setNewTree(to).call();
  return entries.flatMap((e) =>
    [e.oldPath, e.newPath].filter((p): p is string => !!p && p !== "/dev/null"),
  );
}

export const commands = () => [
  command(
    ShowHistory,
    async (scope, { project }) => {
      const name = project ?? scope.workspace.projects()[0]?.name;
      if (!name) throw new Error("No project to show");
      projectOf(scope, name);
      return { surfaceId: await showHistory(scope, whose(scope), name) };
    },
    "Git",
  ),
  command(
    Init,
    async (scope, { project, branch }) => initRepository(scope, project, branch),
    "Git: Init",
  ),
  command(
    GetStatus,
    async (scope, { project }) => withRepo(scope, project, "read", statusOf),
    "Git: Status",
  ),
  command(
    Diff,
    async (scope, { project, path, staged }) =>
      withRepo(scope, project, "read", async (repo) => {
        const diff = repo.git.diff();
        if (staged) diff.setCached(true);
        if (path) diff.setPathFilter(clean(path));
        return { text: visibleDiff(await diff.callText(), repo.visible) };
      }),
    "Git: Diff",
  ),
  command(
    Commit,
    async (scope, { project, message, paths, author, email }) => {
      const text = String(message ?? "").trim();
      if (!text) throw new Error("A commit needs a message");
      return withRepo(scope, project, "tree", async ({ git }) => {
        await stage(git, strings(paths).map(clean));
        const who = authorOf(scope, author, email);
        const c = await git
          .commit()
          .setMessage(text)
          .setAuthor(who.name, who.email)
          .setCommitter(who.name, who.email)
          .call();
        return { id: c.id };
      });
    },
    "Git: Commit",
  ),
  command(
    Log,
    async (scope, { project, max, path }) =>
      withRepo(scope, project, "read", async (repo) => ({
        commits: await logOf(repo, max, path),
      })),
    "Git: Log",
  ),
  command(
    ListBranches,
    async (scope, { project }) => withRepo(scope, project, "read", branchesOf),
    "Git: Branches",
  ),
  command(
    CreateBranch,
    async (scope, { project, name, from }) =>
      withRepo(scope, project, "write", async ({ git }) => {
        const create = git.branchCreate().setName(String(name));
        if (from) create.setStartPoint(String(from));
        await create.call();
        return { name: String(name) };
      }),
    "Git: New Branch",
  ),
  command(
    DeleteBranch,
    async (scope, { project, name, force }) =>
      withRepo(scope, project, "write", async ({ git }) => {
        await git.branchDelete().setBranchNames(String(name)).setForce(!!force).call();
        return { name: String(name) };
      }),
    "Git: Delete Branch",
  ),
  command(
    Switch,
    async (scope, { project, name, create }) =>
      withRepo(scope, project, "tree", async (repo) => {
        const before = (await headOf(repo.git)).head;
        const cmd = repo.git.checkout().setName(String(name));
        if (create) cmd.setCreateBranch(true);
        await cmd.call();
        const after = await headOf(repo.git);
        changed(repo, await changedBetween(repo.git, before, after.head));
        return { branch: after.branch ?? String(name) };
      }),
    "Git: Switch Branch",
  ),
  command(
    Restore,
    async (scope, { project, paths, source, staged }) => {
      const list = strings(paths).map(clean);
      if (!list.length) throw new Error("Restore needs paths");
      return withRepo(scope, project, "tree", async (repo) => {
        const cmd = repo.git.restore();
        for (const p of list) cmd.addPath(p);
        if (source) cmd.setSource(String(source));
        if (staged) cmd.setStaged(true).setWorktree(false);
        else cmd.setWorktree(true);
        await cmd.call();
        if (!staged) changed(repo, list);
        return { paths: list };
      });
    },
    "Git: Restore",
  ),
];

export const menus = () => [
  menu(ShowHistory, { menu: "view", title: "Git", group: "5", icon: "git-branch" }),
];
