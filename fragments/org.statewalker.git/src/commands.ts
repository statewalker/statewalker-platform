// The git commands (statewalker/statewalker-root#858): for the view's buttons, the menus, agents
// (MCP) and the JSON API alike. Each has the server part work on its project's repository for the
// caller (`withRepo`): `.git` must be theirs to reach, a change to the working tree needs the whole
// project writable, and what they read is only what they see.

import {
  type CommandFailure,
  type CommandScope,
  type Ctx,
  childUri,
  command,
  fail,
} from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
import { readText } from "@statewalker/webrun-files";
import {
  AbortMerge,
  Commit,
  CreateBranch,
  DeleteBranch,
  Diff,
  Discard,
  GetStatus,
  Ignore,
  Init,
  ListBranches,
  ListCommitFiles,
  Log,
  Merge,
  OpenChanges,
  Resolve,
  Restore,
  ShowHistory,
  Stage,
  Switch,
  Unstage,
} from "./api.js";
import { accessOf, type GitProject, projectOf, serial, tellWritten } from "./project.js";
import { perform, withRepo } from "./repositories.js";
import { CONFIRM } from "./texts.js";
import { compareInCommit, compareWithHead } from "./versions.js";
import { showHistory } from "./views.js";

/** The caller's user; none for the runtime's own work. */
const whose = (scope: Ctx) =>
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

const IGNORE_FILE = ".gitignore";

/** Adds a line per path to the project's `.gitignore`, those it has not: anchored to the project,
 * and with what git reads as a pattern escaped. */
async function ignore({ files, workspace, root }: GitProject, paths: readonly string[]) {
  const at = `/${IGNORE_FILE}`;
  const text = (await files.exists(at)) ? await readText(files, at) : "";
  const had = new Set(text.split(/\r?\n/));
  const lines: string[] = [];
  for (const path of paths) {
    const name = path.replace(/\/$/, "");
    const folder = (await files.stats(`/${name}`))?.kind === "directory";
    const line = `/${name.replace(/[\\*?[]/g, "\\$&").replace(/ $/, "\\ ")}${folder ? "/" : ""}`;
    if (!had.has(line)) lines.push(line);
    had.add(line);
  }
  if (lines.length) {
    const before = text && !text.endsWith("\n") ? `${text}\n` : text;
    await files.write(at, [new TextEncoder().encode(`${before}${lines.join("\n")}\n`)]);
    workspace.changed(childUri(root, IGNORE_FILE));
  }
  return lines;
}

/** Whether the caller's person agrees to lose changes: asked on their page. */
async function confirmed(
  scope: Ctx,
  what: "discard" | "resolve" | "abort" | "branch",
  paths: readonly string[],
) {
  const text = (key: keyof typeof CONFIRM, params?: Record<string, unknown>) =>
    scope.t(key, CONFIRM[key], params);
  const user = whose(scope);
  const shown = paths.length > 10 ? [...paths.slice(0, 10), "…"] : paths;
  const answer = await scope.get(Workbench).ask({
    ...(user ? { answeredBy: user } : {}),
    title:
      what !== "abort" && paths.length === 1
        ? await text(`${what}.title`, { name: paths[0] })
        : what === "abort"
          ? await text("abort.title")
          : await text(what === "resolve" ? "resolve.titleAll" : "discard.titleAll", {
              count: paths.length,
            }),
    message: [...(paths.length > 1 ? [...shown, ""] : []), await text(`${what}.message`)].join(
      "\n",
    ),
    choices: [
      { id: "yes", label: await text(`${what}.ok`), variant: "destructive" },
      { id: "cancel", label: await text("dialog.cancel") },
    ],
  });
  return answer.choice === "yes";
}

export const commands = () => [
  command(
    ShowHistory,
    async (scope, { project, path, panel }) => {
      if (project) projectOf(scope, project);
      const surfaceId = await showHistory(scope, whose(scope), project, {
        ...(path === undefined ? {} : { path: clean(path) }),
        panel: !!panel,
      });
      return surfaceId ? { surfaceId } : fail(ShowHistory, "no-project", {});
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
  command(Commit, async (scope, { project, message, paths, staged, amend, author, email }) =>
    withRepo(scope, project, "tree", (repo) =>
      repo.run("commit", {
        message: message.trim(),
        paths: strings(paths).map(clean),
        staged: !!staged && !paths?.length,
        amend: !!amend,
        ...authorOf(scope, author, email),
      }),
    ),
  ),
  command(Stage, async (scope, { project, paths }) =>
    withRepo(scope, project, "tree", (repo) =>
      repo.run("stage", { paths: strings(paths).map(clean) }),
    ),
  ),
  command(Unstage, async (scope, { project, paths }) =>
    withRepo(scope, project, "tree", (repo) =>
      repo.run("unstage", { paths: strings(paths).map(clean) }),
    ),
  ),
  command(Discard, async (scope, { project, paths, ask }) => {
    if (ask && !(await confirmed(scope, "discard", paths))) return { paths: [] };
    return withRepo(scope, project, "tree", (repo) =>
      repo.run("discard", { paths: strings(paths).map(clean) }),
    );
  }),
  command(Resolve, async (scope, { project, paths, side, ask }) => {
    if (ask && !(await confirmed(scope, "resolve", paths))) return { paths: [] };
    return withRepo(scope, project, "tree", (repo) =>
      repo.run("resolve", { paths: strings(paths).map(clean), side }),
    );
  }),
  command(Merge, async (scope, { project, name }) =>
    withRepo(scope, project, "tree", (repo) => {
      const { name: by, email } = authorOf(scope);
      return repo.run("merge", { name, by, email });
    }),
  ),
  command(AbortMerge, async (scope, { project, ask }) => {
    if (ask && !(await confirmed(scope, "abort", []))) return { aborted: false };
    await withRepo(scope, project, "tree", (repo) => repo.run("abortMerge", {}));
    return { aborted: true };
  }),
  command(OpenChanges, async (scope, { project, path, commit, page }) => {
    const at = clean(path);
    if (!commit) await compareWithHead(scope, project, at, page);
    else await compareInCommit(scope, project, at, commit, page);
    return {};
  }),
  // without the files the caller may not see
  command(ListCommitFiles, async (scope, { project, id }) =>
    withRepo(scope, project, "read", async (repo) => {
      const { files, parent } = await repo.run("commitFiles", { id });
      return {
        files: files
          .filter((f) => repo.visible(f.path))
          .map(({ from, ...f }) => (from && repo.visible(from) ? { ...f, from } : f)),
        ...(parent ? { parent } : {}),
      };
    }),
  ),
  command(Ignore, async (scope, { project, paths }) => {
    const at = projectOf(scope, project);
    const access = accessOf(scope, at);
    access.assert(IGNORE_FILE, "write");
    for (const path of paths) access.assert(clean(path), "read");
    const lines = await serial(scope.workspace, at.root, () => ignore(at, paths.map(clean)));
    tellWritten(at);
    return { lines };
  }),
  command(Log, async (scope, { project, max, path, incoming }) =>
    withRepo(scope, project, "read", (repo) =>
      repo.run("log", { max, ...(path ? { path: clean(path) } : {}), incoming: !!incoming }),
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
  command(DeleteBranch, async (scope, { project, name, force, ask }) => {
    const deleting = (forced: boolean) =>
      withRepo(scope, project, "write", (repo) =>
        repo.run("deleteBranch", { name, force: forced }),
      );
    try {
      return await deleting(!!force);
    } catch (e) {
      if (!ask || (e as CommandFailure).code !== "unmerged") throw e;
      return (await confirmed(scope, "branch", [name])) ? deleting(true) : { name, kept: true };
    }
  }),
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
