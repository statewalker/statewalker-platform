// The git commands (statewalker/statewalker-root#858): for the view's buttons, the menus, agents
// (MCP) and the JSON API alike. Each has the server part work on its project's repository for the
// caller (`withRepo`): `.git` must be theirs to reach, a change to the working tree needs the whole
// project writable, and what they read is only what they see.

import { type CommandScope, command, fail } from "@statewalker/core.sdk";
import {
  Commit,
  CreateBranch,
  DeleteBranch,
  Diff,
  GetStatus,
  Init,
  ListBranches,
  Log,
  Restore,
  ShowHistory,
  Switch,
} from "./api.js";
import { accessOf, projectOf, serial, tellWritten } from "./project.js";
import { perform, withRepo } from "./repositories.js";
import { showHistory } from "./views.js";

/** The caller's user; none for the runtime's own work. */
const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const clean = (path: string) => path.replace(/^\/+/, "");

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

/** Who authors a commit: the arguments, else the caller's user (an address of no mailbox). */
function authorOf(scope: CommandScope, author?: string, email?: string) {
  const user = scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : "runtime";
  const name = String(author || user || "runtime");
  return { name, email: String(email || `${name}@users.noreply.statewalker`) };
}

export const commands = () => [
  command(
    ShowHistory,
    async (scope, { project }) => {
      const name = project ?? scope.workspace.mounts()[0]?.name;
      if (!name) return fail(ShowHistory, "no-project", {});
      projectOf(scope, name);
      return { surfaceId: await showHistory(scope, whose(scope), name) };
    },
    { menu: { menu: "view", group: "development", icon: "git-branch" } },
  ),
  command(Init, async (scope, { project, branch }) => {
    const at = projectOf(scope, project);
    accessOf(scope, at).assertGit("write");
    return serial(scope.workspace, at.root, async () => {
      const made = await perform(at, "init", { branch });
      if (made.created) tellWritten(at);
      return made;
    });
  }),
  // without what the caller may not see
  command(GetStatus, async (scope, { project }) =>
    withRepo(scope, project, "read", async (repo) => {
      const status = await repo.run("status", {});
      const told = await Promise.all(status.entries.map((e) => repo.tells(e.path)));
      const entries = status.entries.filter((_, i) => told[i]);
      return { ...status, clean: entries.length === 0, entries };
    }),
  ),
  command(Diff, async (scope, { project, path, staged }) =>
    withRepo(scope, project, "read", async (repo) => {
      const { text } = await repo.run("diff", {
        ...(path ? { path: clean(path) } : {}),
        staged: !!staged,
      });
      return { text: visibleDiff(text, repo.visible) };
    }),
  ),
  // a message of some text: the input's schema says so
  command(Commit, async (scope, { project, message, paths, author, email }) =>
    withRepo(scope, project, "tree", (repo) =>
      repo.run("commit", {
        message: message.trim(),
        paths: strings(paths).map(clean),
        ...authorOf(scope, author, email),
      }),
    ),
  ),
  command(Log, async (scope, { project, max, path }) =>
    withRepo(scope, project, "read", (repo) =>
      repo.run("log", { max, ...(path ? { path: clean(path) } : {}) }),
    ),
  ),
  command(ListBranches, async (scope, { project }) =>
    withRepo(scope, project, "read", (repo) => repo.run("branches", {})),
  ),
  command(CreateBranch, async (scope, { project, name, from }) =>
    withRepo(scope, project, "write", (repo) =>
      repo.run("createBranch", { name, ...(from ? { from } : {}) }),
    ),
  ),
  command(DeleteBranch, async (scope, { project, name, force }) =>
    withRepo(scope, project, "write", (repo) => repo.run("deleteBranch", { name, force: !!force })),
  ),
  command(Switch, async (scope, { project, name, create }) =>
    withRepo(scope, project, "tree", (repo) => repo.run("switch", { name, create: !!create })),
  ),
  // at least one path: the input's schema says so
  command(Restore, async (scope, { project, paths, source, staged }) =>
    withRepo(scope, project, "tree", (repo) =>
      repo.run("restore", {
        paths: strings(paths).map(clean),
        ...(source ? { source } : {}),
        staged: !!staged,
      }),
    ),
  ),
];
