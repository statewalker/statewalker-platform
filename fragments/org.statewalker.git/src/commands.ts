// The git commands (statewalker/statewalker-root#858): for the view's buttons, the menus, agents
// (MCP) and the JSON API alike. Each has the server part work on its project's repository for the
// caller (`withRepo`): `.git` must be theirs to reach, a change to the working tree needs the whole
// project writable, and what they read is only what they see.

import {
  type ArgsOf,
  byAgent,
  type CommandFailure,
  type CommandScope,
  type Ctx,
  childUri,
  command,
  fail,
  provide,
  shownPath,
} from "@statewalker/core.sdk";
import { AllowedCalls } from "@statewalker/fragment.assistant/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { CallPreview, Workbench } from "@statewalker/system.workbench/api";
import { confirmed as asked } from "@statewalker/system.workbench/undo";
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
import { visibleDiff } from "./diff-text.js";
import {
  accessOf,
  type GitProject,
  projectNamed,
  projectOf,
  serial,
  tellWritten,
} from "./project.js";
import { perform, refusedIn, withRepo } from "./repositories.js";
import { CONFIRM, KEPT_HERE } from "./texts.js";
import { compareInCommit, compareWithHead } from "./versions.js";
import { showHistory } from "./views.js";
import type { Change } from "./work.js";

/** The caller's user; none for the runtime's own work. */
const whose = (scope: Ctx) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const clean = (path: string) => path.replace(/^\/+/, "");
/** A text that can't begin a line of its own. */
const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, " ");

/** Who authors a commit: the arguments, else the caller's user (an address of no mailbox). */
function authorOf(scope: CommandScope, author?: string, email?: string) {
  const user = scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : "runtime";
  const name = String(author || user || "runtime");
  return { name, email: String(email || `${name}@users.noreply.statewalker`) };
}

/** For what tells the history: open to agents, though the fragment hides `.git` from them. */
const OPEN = { open: true };

/** Whether this very commit was allowed to the caller's agent (a commit added, not one replaced). */
const allowed = (scope: Ctx, args: { amend?: boolean }) =>
  !args.amend &&
  scope.workspace.registry.has(AllowedCalls.id) &&
  scope.workspace.require(AllowedCalls).take(Commit.id, args, whose(scope));

/** What a commit is asked to record, told in one way for its question and for the commit itself. */
const which = ({ paths, staged }: { paths?: readonly string[]; staged?: boolean }) => {
  const named = strings(paths).map(clean);
  return { paths: named, staged: !!staged && !named.length };
};

/** The changes that a commit records: what is staged, and the changes at `paths` (all
 * without them). Of a path that may be a pattern, every change is told. */
const recorded = (entries: readonly Change[], { paths, staged }: ReturnType<typeof which>) => {
  const named = paths.map((p) => p.replace(/\/+$/, ""));
  if (!named.length) return staged ? entries.filter((e) => e.staged) : entries;
  if (named.some((p) => !p || /[*?[\\:]|(^|\/)\.{1,2}(\/|$)|\/\//.test(p))) return entries;
  // (a new folder that is a repository of its own is one entry, "docs/")
  return entries.filter(
    ({ path, staged: ready }) =>
      ready ||
      named.some(
        (p) =>
          path === p ||
          path.startsWith(`${p}/`) ||
          // (a file that became a folder: recording what is in it removes the file)
          p.startsWith(`${path}/`) ||
          (path.endsWith("/") && `${p}/`.startsWith(path)),
      ),
  );
};

const IGNORE_FILE = ".gitignore";

/** Adds a line per path to the project's `.gitignore`, those it has not: anchored to the project,
 * and with what git reads as a pattern escaped. */
async function ignore(
  { files, workspace, root }: GitProject,
  paths: readonly string[],
  /** They are folders, there already or not. */
  folders = false,
) {
  const at = `/${IGNORE_FILE}`;
  const text = (await files.exists(at)) ? await readText(files, at) : "";
  const had = new Set(text.split(/\r?\n/));
  const lines: string[] = [];
  for (const path of paths) {
    const name = path.replace(/\/$/, "");
    const folder = folders || (await files.stats(`/${name}`))?.kind === "directory";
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

/** The folder the project's builds write ("build"): its manifest's `output`, or the usual one when
 * it names builders. None for a project that is not built, or whose manifest can't be read. */
async function builtInto({ files }: GitProject): Promise<string | undefined> {
  const text = await readText(files, "/.project/manifest.json").catch(() => "");
  let manifest: { output?: unknown; builders?: unknown } | null = null;
  try {
    manifest = JSON.parse(text);
  } catch {}
  const builders = manifest?.builders;
  const output = manifest?.output || (Array.isArray(builders) && builders.length ? "build" : "");
  if (typeof output !== "string") return;
  const parts = output.split("/").filter((o) => o && o !== ".");
  // (a hidden folder or one outside is no output: the builds refuse it too)
  if (!parts.length || output.startsWith("/") || parts.some((o) => o.startsWith("."))) return;
  return parts.join("/");
}

/** Of the conflicting files at `paths` (all of them: none given), those whose text still holds the
 * marks of the conflict. */
async function markedOf(scope: Ctx, name: string, paths: readonly string[]) {
  const project = projectOf(scope, name);
  const { entries } = await scope.command(GetStatus)({ project: project.root });
  const within = (path: string) =>
    !paths.length || paths.some((p) => p === "." || path === p || path.startsWith(`${p}/`));
  const marked: string[] = [];
  for (const { path, state } of entries) {
    if (state !== "conflicting" || !within(path)) continue;
    const text = await readText(project.files, `/${path}`).catch(() => "");
    if (/^<{7}(\s|$)/m.test(text) && /^>{7}(\s|$)/m.test(text)) marked.push(path);
  }
  return marked;
}

/** Whether the caller's person agrees to lose changes. Who may not make them is refused first. */
async function confirmed(
  scope: Ctx,
  project: string,
  what: "discard" | "restore" | "resolve" | "marks" | "abort" | "delete" | "branch",
  paths: readonly string[],
) {
  const text = (key: keyof typeof CONFIRM, params?: Record<string, unknown>) =>
    scope.t(key, CONFIRM[key], params);
  const need = what === "delete" || what === "branch" ? "write" : "tree";
  await withRepo(scope, project, need, async () => {});
  const shown = paths.length > 10 ? [...paths.slice(0, 10), "…"] : paths;
  return asked(scope, {
    title:
      what !== "abort" && paths.length === 1
        ? await text(`${what}.title`, { name: paths[0] })
        : what === "abort"
          ? await text("abort.title")
          : await text(
              what === "resolve"
                ? "resolve.titleAll"
                : what === "marks"
                  ? "marks.titleAll"
                  : what === "restore"
                    ? "restore.titleAll"
                    : "discard.titleAll",
              {
                count: paths.length,
              },
            ),
    message: [...(paths.length > 1 ? [...shown, ""] : []), await text(`${what}.message`)].join(
      "\n",
    ),
    yes: await text(`${what}.ok`),
  });
}

/** Says where the history of a folder of the person's computer is. */
async function tellKept(scope: Ctx, { root }: GitProject) {
  if (!scope.workspace.registry.has(Workbench.id)) return;
  const user = whose(scope);
  const text = await scope.t("init.kept", KEPT_HERE, { folder: shownPath(root) });
  scope.get(Workbench).notify("success", text, user ? { user } : {});
}

export const commands = () => [
  command(
    ShowHistory,
    async (scope, { project: name, path, panel }) => {
      const project = name && (await projectNamed(scope, name));
      if (project) projectOf(scope, project);
      const surfaceId = await showHistory(scope, whose(scope), project, {
        ...(path === undefined ? {} : { path: clean(path) }),
        panel: !!panel,
      });
      return surfaceId ? { surfaceId } : fail(ShowHistory, "no-project", {});
    },
    { menu: { menu: "view", icon: "git-branch" } },
  ),
  command(Init, async (scope, { project, branch }) => {
    const at = projectOf(scope, await projectNamed(scope, project));
    accessOf(scope, at).assertGit("write");
    return serial(scope.workspace, at.root, async () => {
      const made = await perform(at, "init", { branch }).catch(refusedIn(at));
      if (made.created) {
        // what the builds write is no source: left out from the start, unless the project says itself
        // what is left out
        const output = await builtInto(at);
        if (output && !(await at.files.exists(`/${IGNORE_FILE}`))) await ignore(at, [output], true);
        tellWritten(at);
        if (at.mount.require(ProjectFiles).keepsGit) await tellKept(scope, at);
      }
      return made;
    });
  }),
  // without what the caller may not see
  command(GetStatus, async (scope, { project, ignored }) =>
    withRepo(
      scope,
      project,
      "read",
      async (repo) => {
        const status = await repo.run("status", ignored ? { ignored } : {});
        const told = await Promise.all(status.entries.map((e) => repo.tells(e.path)));
        const entries = status.entries.filter((_, i) => told[i]);
        const others = status.ignored ?? [];
        const ours = await Promise.all(others.map((path) => repo.tells(path)));
        return {
          ...status,
          clean: entries.length === 0,
          entries,
          ...(ignored && { ignored: others.filter((_, i) => ours[i]) }),
        };
      },
      OPEN,
    ),
  ),
  command(Diff, async (scope, { project, path, staged }) =>
    withRepo(
      scope,
      project,
      "read",
      async (repo) => {
        const { text } = await repo.run("diff", {
          ...(path ? { path: clean(path) } : {}),
          staged: !!staged,
        });
        return { text: visibleDiff(text, repo.visible) };
      },
      OPEN,
    ),
  ),
  // a message of some text: the input's schema says so
  command(Commit, async (scope, args) => {
    const { project, message, amend, author, email } = args;
    return withRepo(
      scope,
      project,
      "tree",
      async (repo) => {
        // an agent's commit records what its question named, and git's side sees to it
        const agent = byAgent(scope);
        const only = agent
          ? recorded((await repo.run("changes", {})).changes, which(args)).flatMap(
              ({ path, from }) => [path, ...(from ? [from] : [])],
            )
          : undefined;
        return repo.run("commit", {
          message: message.trim(),
          ...which(args),
          ...(only ? { only } : {}),
          amend: !!amend,
          ...authorOf(scope, author, email),
        });
      },
      { open: allowed(scope, args) },
    );
  }),
  // what an agent's person is asked to allow: the message, and every file it records
  provide(CallPreview, {
    level: "workspace",
    create: (workspace) => ({
      command: Commit.id,
      async changes(args, { caller }) {
        const asked = args as ArgsOf<typeof Commit>;
        const { project, message, amend, author, email } = asked;
        const { entries, merging, unseen } = await withRepo(
          { workspace, caller },
          project,
          "read",
          async (repo) => {
            // each file of a new folder too: they are what is allowed
            const { changes, merging } = await repo.run("changes", {});
            const all = recorded(changes, which(asked));
            const told = await Promise.all(
              all.map(
                async ({ path, from }) =>
                  (await repo.tells(path)) && (!from || (await repo.tells(from))),
              ),
            );
            const entries = all.filter((_, i) => told[i]);
            return { entries, merging, unseen: all.length - entries.length };
          },
          OPEN,
        );
        const by = oneLine([author, email && `<${email}>`].filter(Boolean).join(" "));
        return [
          `${amend ? "Replaces the last commit" : "A commit"} in ${shownPath(project)}`,
          ...(merging ? [`It ends the merge of ${merging}`] : []),
          ...(by ? [`Author: ${by}`] : []),
          "",
          // indented as in a log: no line of it reads as a file's
          ...message
            .trim()
            .split(/\r\n|[\r\n\u2028\u2029]/)
            .map((line) => `    ${line}`),
          "",
          ...entries.map(({ path, from, staged, unstaged }) => {
            const letter = (which(asked).staged ? staged : unstaged) ?? staged ?? "?";
            return `${letter} ${from ? `${oneLine(from)} -> ` : ""}${oneLine(path)}`;
          }),
          ...(unseen ? [`and ${unseen} more, hidden from the agent`] : []),
          ...(entries.length || unseen ? [] : ["No file is changed."]),
        ].join("\n");
      },
    }),
  }),
  command(Stage, async (scope, { project, paths, ask }) => {
    const given = strings(paths).map(clean);
    if (ask) {
      const marked = await markedOf(scope, await projectNamed(scope, project), given);
      if (marked.length && !(await confirmed(scope, project, "marks", marked)))
        return { paths: [] };
    }
    return withRepo(scope, project, "tree", (repo) => repo.run("stage", { paths: given }));
  }),
  command(Unstage, async (scope, { project, paths }) =>
    withRepo(scope, project, "tree", (repo) =>
      repo.run("unstage", { paths: strings(paths).map(clean) }),
    ),
  ),
  command(Discard, async (scope, { project, paths, confirm = true }) => {
    if (confirm && !(await confirmed(scope, project, "discard", paths))) return { paths: [] };
    return withRepo(scope, project, "tree", (repo) =>
      repo.run("discard", { paths: strings(paths).map(clean) }),
    );
  }),
  command(Resolve, async (scope, { project, paths, side, confirm = true }) => {
    if (confirm && !(await confirmed(scope, project, "resolve", paths))) return { paths: [] };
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
  command(AbortMerge, async (scope, { project, confirm = true }) => {
    if (confirm && !(await confirmed(scope, project, "abort", []))) return { aborted: false };
    await withRepo(scope, project, "tree", (repo) => repo.run("abortMerge", {}));
    return { aborted: true };
  }),
  command(OpenChanges, async (scope, { project: name, path, commit, page }) => {
    const project = await projectNamed(scope, name);
    const at = clean(path);
    if (!commit) await compareWithHead(scope, project, at, page);
    else await compareInCommit(scope, project, at, commit, page);
    return {};
  }),
  // without the files the caller may not see
  command(ListCommitFiles, async (scope, { project, id }) =>
    withRepo(
      scope,
      project,
      "read",
      async (repo) => {
        const { files, parent } = await repo.run("commitFiles", { id });
        return {
          files: files
            .filter((f) => repo.visible(f.path))
            .map(({ from, ...f }) => (from && repo.visible(from) ? { ...f, from } : f)),
          ...(parent ? { parent } : {}),
        };
      },
      OPEN,
    ),
  ),
  command(Ignore, async (scope, { project, paths }) => {
    const at = projectOf(scope, await projectNamed(scope, project));
    const access = accessOf(scope, at);
    access.assert(IGNORE_FILE, "write");
    for (const path of paths) access.assert(clean(path), "read");
    const lines = await serial(scope.workspace, at.root, () => ignore(at, paths.map(clean)));
    tellWritten(at);
    return { lines };
  }),
  command(Log, async (scope, { project, max, path, incoming }) =>
    withRepo(
      scope,
      project,
      "read",
      async (repo) =>
        // which commits changed a file is told to who sees it
        path && !repo.visible(clean(path))
          ? { commits: [] }
          : repo.run("log", { max, ...(path ? { path: clean(path) } : {}), incoming: !!incoming }),
      OPEN,
    ),
  ),
  command(ListBranches, async (scope, { project }) =>
    withRepo(scope, project, "read", (repo) => repo.run("branches", {}), OPEN),
  ),
  command(CreateBranch, async (scope, { project, name, from }) =>
    withRepo(scope, project, "write", (repo) =>
      repo.run("createBranch", { name, ...(from ? { from } : {}) }),
    ),
  ),
  command(DeleteBranch, async (scope, { project, name, force, confirm = true }) => {
    const deleting = (forced: boolean) =>
      withRepo(scope, project, "write", (repo) =>
        repo.run("deleteBranch", { name, force: forced }),
      );
    if (confirm && !(await confirmed(scope, project, "delete", [name])))
      return { name, kept: true };
    try {
      return await deleting(!!force);
    } catch (e) {
      if (!confirm || (e as CommandFailure).code !== "unmerged") throw e;
      return (await confirmed(scope, project, "branch", [name]))
        ? deleting(true)
        : { name, kept: true };
    }
  }),
  command(Switch, async (scope, { project, name, create }) =>
    withRepo(scope, project, "tree", (repo) => repo.run("switch", { name, create: !!create })),
  ),
  // at least one path: the input's schema says so
  command(Restore, async (scope, { project, paths, source, staged, confirm = true }) => {
    // the index alone loses no file
    if (confirm && !staged && !(await confirmed(scope, project, "restore", paths)))
      return { paths: [] };
    return withRepo(scope, project, "tree", (repo) =>
      repo.run("restore", {
        paths: strings(paths).map(clean),
        ...(source ? { source } : {}),
        staged: !!staged,
      }),
    );
  }),
];
