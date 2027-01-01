// The history view (statewalker/statewalker-root#858): a member's view of a project's history,
// its id per member and project, `params.user` its audience (the runtime's view hub serves it to
// that member alone, statewalker-platform#324). Its `load` runs as the runtime, which knows no
// member's path rules, so it sets only the labels: the data is filled as the member, through the
// commands (their access holds), by the Show command and by every action, which run with the
// member's connection as caller. One component of the client half (`GitPanel`) draws it; its tab
// (the type's title and icon, the title "Git: <project>" as `load` sets it) comes with its
// surface, so the client half registers no surface.

import {
  type CommandFailure,
  type Ctx,
  changeWhen,
  childUri,
  Projects,
  shownPath,
  typedUri,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { OpenResource, ProjectChanges } from "@statewalker/system.files/api";
import { ProjectChosen, Workbench, type WorkbenchApi } from "@statewalker/system.workbench/api";
import {
  AbortMerge,
  AddRemote,
  type Branches,
  type Checkpoint,
  Clone,
  CloseVersion,
  Commit,
  type CommitInfo,
  DeleteBranch,
  Diff,
  Discard,
  ExportBundle,
  Fetch,
  GetStatus,
  GIT_PANEL,
  HISTORY_TYPE,
  historyView,
  ImportBundle,
  Init,
  ListBranches,
  ListCheckpoints,
  ListCommitFiles,
  ListRemotes,
  Log,
  MAX_LOG,
  Merge,
  OpenChanges,
  OpenVersion,
  Pull,
  Push,
  type Remote,
  RemoveRemote,
  Resolve,
  RestoreCheckpoint,
  Stage,
  type Status,
  Switch,
  Sync,
  TakeCheckpoint,
  Unstage,
} from "./api.js";
import { repositoriesSeen } from "./file-status.js";
import { onRepositoryWritten, projectOf } from "./project.js";
import { withRepo } from "./repositories.js";
import { TEXTS } from "./texts.js";
import { versionsSeen } from "./version-folders.js";
import { compares } from "./versions.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)] as const),
    ),
  );
}

/** What the view offers to show: every mount by its name, and every project folder (#857) the
 * caller sees inside one, by its URI. */
async function projectsOf(ctx: Ctx): Promise<string[]> {
  const { workspace, caller } = ctx;
  const mounts = workspace.storages();
  const roots = new Set(mounts.map((m) => m.root));
  const folders = workspace.registry.has(Projects.id)
    ? (await ctx.get(Projects).list(caller ? { caller } : {}))
        .map((p) => p.uri)
        .filter((uri) => !roots.has(uri))
    : [];
  // and the repositories in folders that are no projects
  const seen = repositoriesSeen(ctx).filter((uri) => !roots.has(uri));
  return [...mounts.map((m) => m.name), ...[...new Set([...folders, ...seen])].sort()];
}

/** The workbench, where the application has one: it knows the project a member works in. */
const workbench = ({ workspace }: Ctx): WorkbenchApi | undefined =>
  workspace.registry.has(Workbench.id) ? workspace.require(Workbench) : undefined;

const tracked = (ctx: Ctx, project: string) =>
  ctx.runtime.run(GetStatus, { project }).then(
    () => true,
    () => false,
  );

/** The project a view shows that was opened for none: the one it stays on (`pinned`), the one its
 * member works in, the one it shows (`shown`), or the first; undefined with no storage at all. A
 * project's folder in a storage kept in one repository is that repository's. */
async function followed(
  ctx: Ctx,
  user: string,
  { pinned, shown, chosen }: { pinned?: unknown; shown?: unknown; chosen?: unknown } = {},
): Promise<string | undefined> {
  const projects = await projectsOf(ctx);
  // a repository in a folder that is no project, opened from the files
  if (typeof shown === "string" && !projects.includes(shown) && (await tracked(ctx, shown)))
    projects.push(shown);
  const mounts = ctx.workspace.mounts();
  const uri = workbench(ctx)?.projectOf(user);
  const works = mounts.find((m) => m.root === uri)?.name ?? uri;
  const found = [pinned, works, shown].find((p) => typeof p === "string" && projects.includes(p));
  if (typeof found !== "string" || found !== works || found === pinned)
    return (found as string | undefined) ?? projects[0];
  const around = mounts.find((m) => found.startsWith(`${m.root}/`))?.name;
  if (found === chosen || (await tracked(ctx, found))) return found;
  if (around && found !== shown && (await tracked(ctx, around))) return around;
  // (the one chosen in this view stays, to make a repository of it perhaps)
  // no repository itself: the one shown that is in it, else the only one there
  const root = projectOf(ctx, found).root;
  const inside = repositoriesSeen(ctx).filter((uri) => uri.startsWith(`${root}/`));
  if (typeof shown === "string" && shown.startsWith(`${root}/`) && (await tracked(ctx, shown)))
    return shown;
  return inside.length === 1 ? inside[0] : found;
}

/** The history views open per workspace (id -> its project's folder URI), and the change
 * stream's subscription that marks them stale. */
const open = new WeakMap<Workspace, Map<string, string>>();

let changes = 0;
/** Has the panel of the view `id` read it again. */
function outdate(workspace: Workspace, id: string) {
  const gone = () => open.get(workspace)?.delete(id); // closed meanwhile
  // (counted from the clock: a view kept over a restart knows it for new)
  changes = Math.max(changes + 1, Date.now());
  workspace.require(Views).update(id, { stale: changes }).catch(gone);
}
// what git wrote in `.git` alone (a fetch, a commit made elsewhere) is no change of the files
onRepositoryWritten((workspace, root) => {
  for (const [view, at] of open.get(workspace) ?? []) if (at === root) outdate(workspace, view);
});

/** A history view is stale once the change stream (#857) touches its project's files: its panel
 * reads it again, as its member (the stream itself is read as the runtime, and only says when:
 * `workspace.require` here on purpose, the subscription outlives every caller). */
function watch(ctx: Ctx, id: string, root: string) {
  const { workspace } = ctx;
  let views = open.get(workspace);
  if (!views) {
    views = new Map();
    open.set(workspace, views);
    if (workspace.registry.has(ProjectChanges.id)) {
      const known = views;
      workspace.require(ProjectChanges).subscribe((batch) => {
        for (const [view, at] of known) {
          if (batch.uris.some((u) => u === at || u.startsWith(`${at}/`))) outdate(workspace, view);
        }
      });
    }
  }
  views.set(id, root);
}

/** What a view shows of its project: the changed file whose diff it draws, the path whose history
 * alone it lists, and the commit whose files it lists ("": none). */
interface Shown {
  selected?: string;
  path?: string;
  commit?: string;
  /** How many commits it lists. */
  max?: number;
}
/** How many commits it lists at first; "Show more" lists four times as many. */
const FIRST = 100;
/** How many files of a new folder it lists. */
const MAX_INSIDE = 200;
const shownIn = (data: Record<string, unknown>): Shown => ({
  selected: String(data.selected ?? ""),
  path: String(data.path ?? ""),
  commit: String(data.commit ?? ""),
  max: Number(data.max) || FIRST,
});

/** The view's data, read as the scope's caller: what their commands answer them. */
export async function dataOf(
  ctx: Ctx,
  project: string,
  { selected = "", path = "", commit = "", max: asked = FIRST }: Shown = {},
): Promise<Record<string, unknown>> {
  const run = ctx.runtime.run.bind(ctx.runtime);
  const max = Math.min(Math.max(Number(asked) || FIRST, 1), MAX_LOG);
  const projects = await projectsOf(ctx);
  if (!projects.includes(project)) projects.push(project);
  let status: Status | null = null;
  let error = "";
  try {
    status = await run(GetStatus, { project });
  } catch (e) {
    // no repository yet: the view offers to make one
    error = (e as CommandFailure).code === "not-a-repository" ? "" : failure(e);
  }
  const repository = status !== null;
  const empty = { commits: [] as CommitInfo[] };
  const [log, branches, remotes, checkpoints] = repository
    ? await Promise.all([
        run(Log, { project, max, ...(path ? { path } : {}) }).catch(() => empty),
        run(ListBranches, { project }).catch((): Branches => ({ branches: [] })),
        run(ListRemotes, { project }).catch(() => ({ remotes: [] as Remote[] })),
        run(ListCheckpoints, { project }).catch(() => ({ checkpoints: [] as Checkpoint[] })),
      ])
    : [
        empty,
        { branches: [] } as Branches,
        { remotes: [] as Remote[] },
        await run(ListCheckpoints, { project }).catch(() => ({ checkpoints: [] as Checkpoint[] })),
      ];
  const entry = status?.entries.find((e) => e.path === selected);
  const diff =
    entry && entry.state !== "untracked"
      ? (
          await run(Diff, { project, path: selected, staged: !entry.unstaged }).catch(() => ({
            text: "",
          }))
        ).text
      : "";
  // a new folder is one entry: what a commit would take of it
  const inside =
    entry?.state === "untracked" && selected.endsWith("/")
      ? await withRepo(ctx, project, "read", async (repo) => {
          const files = await repo.run("inside", { folder: selected });
          const told = await Promise.all(files.slice(0, MAX_INSIDE).map((f) => repo.tells(f)));
          return { files: files.filter((_, i) => told[i]), more: files.length > MAX_INSIDE };
        }).catch(() => undefined)
      : undefined;
  // what the remote has more, as last fetched
  const { commits: incoming } =
    status?.upstream?.behind && !path
      ? await run(Log, { project, max: 100, incoming: true }).catch(() => empty)
      : empty;
  const listed = [...log.commits, ...incoming].some((c) => c.id === commit);
  const files = listed
    ? (await run(ListCommitFiles, { project, id: commit }).catch(() => ({ files: [] }))).files
    : [];
  return {
    project,
    projects,
    repository,
    status,
    commits: log.commits,
    incoming,
    path,
    max,
    // (as many as were asked for: there may be more)
    more: max < MAX_LOG && log.commits.length === max,
    versions: versionsSeen(ctx, project),
    commit: listed ? commit : "",
    files,
    branches,
    remotes: remotes.remotes,
    checkpoints: checkpoints.checkpoints,
    selected: entry ? selected : "",
    diff,
    inside: inside ?? null,
    comparable: compares(ctx),
    error,
  };
}

/** Opens (or brings back) the caller's view of `project`, filled as the caller; with none named,
 * their view that follows the project they work in. Undefined when there is none to show. */
export async function showHistory(
  ctx: Ctx,
  user: string,
  name?: string,
  /** `panel`: `name` is shown in the view that follows them. */
  { path, panel = false }: { path?: string; panel?: boolean } = {},
) {
  const views = ctx.get(Views);
  const own = panel ? undefined : name;
  const id = historyView(user, own ?? "");
  const shown = await views.get(id);
  const at = {
    pinned: shown?.fields.pinned,
    shown: shown?.data.project,
    chosen: shown?.data.chosen,
  };
  const project = name ?? (await followed(ctx, user, at));
  if (!project) return undefined;
  const surfaceId = await views.open({
    id,
    type: HISTORY_TYPE,
    params: { ...(user ? { user } : {}), ...(own ? { project: own } : {}) },
  });
  if (panel && at.pinned) await views.update(id, { pinned: project });
  // asked for a path's history, else what it showed stays
  const its = shown?.data.project === project ? shownIn(shown.data) : {};
  await views.update(id, await dataOf(ctx, project, path === undefined ? its : { path }));
  watch(ctx, surfaceId, projectOf(ctx, project).root);
  return surfaceId;
}

export const views = () => {
  /** Runs an action's commands as the member, then reads the view's data again as them; a
   * refusal shows as `error`. */
  const acting =
    (fn: (ctx: Ctx, project: string, input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, ctx }: ActionContext) => {
      const given = (input ?? {}) as Record<string, unknown>;
      // the project the page showed: the view may have followed its member to another since
      const project = String(
        given.project ?? object.data.project ?? (object.params as { project?: string }).project,
      );
      // read again by itself (`auto`: the files changed, as a refused action too may change them):
      // what was refused stays said until the member does something else
      let error = given.auto === true ? String(object.data.refused ?? "") : "";
      try {
        await fn(ctx, project, given);
      } catch (e) {
        error = failure(e);
      }
      const its = object.data.project === project ? shownIn(object.data) : {};
      const { show } = given as { show?: Shown };
      Object.assign(object.data, await dataOf(ctx, project, { ...its, ...show }));
      object.data.refused = error;
      if (error) object.data.error = error;
    };
  const userOf = (object: ActionContext["object"]) =>
    String((object.params as { user?: string } | undefined)?.user ?? "");
  const shows = async ({ object, ctx }: Pick<ActionContext, "object" | "ctx">, project: string) => {
    Object.assign(object.data, await dataOf(ctx, project));
    watch(ctx, object.id, projectOf(ctx, project).root);
  };
  /** Shows the project a view opened for none follows. */
  const follow = async ({ object, ctx }: Pick<ActionContext, "object" | "ctx">) => {
    if ((object.params as { project?: string }).project) return;
    const { project: shown, chosen } = object.data;
    const at = { pinned: object.fields.pinned, shown, chosen };
    const project = await followed(ctx, userOf(object), at);
    if (project && project !== object.data.project) await shows({ object, ctx }, project);
  };
  return [
    viewType({
      type: HISTORY_TYPE,
      title: "Git",
      icon: "git-branch",
      // under the explorer: committing goes on beside the editors, never over them
      place: { zone: "side" },
      // the project it stays on, whatever its member works in ("" or none: it follows them)
      fields: ["pinned"],
      on: [changeWhen(ProjectChosen, ({ user }, p) => !p.project && user === (p.user ?? ""))],
      data: [
        "title",
        "labels",
        "project",
        "projects",
        "chosen",
        "repository",
        "status",
        "commits",
        "incoming",
        "path",
        "max",
        "more",
        "versions",
        "commit",
        "files",
        "branches",
        "remotes",
        "checkpoints",
        "selected",
        "diff",
        "inside",
        "comparable",
        "error",
        "refused",
        "stale",
        "follows",
        "current",
      ],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        const own = String((object.params as { project?: string })?.project ?? "");
        const project = String(object.data.project || own);
        // opened for no project: the panel, as its member, follows the one they work in
        object.data.follows = !own;
        object.data.current = own ? "" : (workbench(ctx)?.projectOf(userOf(object)) ?? "");
        object.data.labels = labels;
        // the tab's title: the type's ("Git", translated as `views.history`) and the project
        const name = shownPath(project).split("/").pop();
        const title = object.data.title ?? labels["view.title"];
        object.data.title = name ? `${title}: ${name}` : title;
        object.data.project ||= project;
      },
      components: () => [{ id: "root", component: GIT_PANEL }],
      // a viewer's view follows them too
      readerActions: ["refresh", "show", "compare", "edit", "follow", "project", "pin"],
      actions: {
        refresh: acting(async () => {}),
        /** Another part of the project (`show`): a file's diff, a commit's files, a path's
         * history. */
        show: acting(async () => {}),
        compare: acting((ctx, project, { path, commit, page }) =>
          ctx.runtime.run(OpenChanges, {
            project,
            path: String(path),
            ...(commit ? { commit: String(commit) } : {}),
            ...(page ? { page: String(page) } : {}),
          }),
        ),
        /** The file itself, in its editor (to resolve a conflict in it). */
        edit: acting((ctx, project, { path }) =>
          ctx.runtime.run(OpenResource, {
            uri: childUri(projectOf(ctx, project).root, String(path)),
          }),
        ),
        /** A version of the files as a folder beside the project's, shown in the explorer. */
        openVersion: acting((ctx, project, { version }) =>
          ctx.runtime.run(OpenVersion, { project, version: String(version ?? "") }),
        ),
        closeVersion: acting((ctx, _, { uri }) =>
          ctx.runtime.run(CloseVersion, { uri: String(uri ?? "") }),
        ),
        init: acting((ctx, project) => ctx.runtime.run(Init, { project })),
        /** Brings a repository into the folder `into` (a path as it is shown), and shows it. */
        clone: async (action) => {
          const { object, input, ctx } = action;
          const { url, into } = (input ?? {}) as { url?: unknown; into?: unknown };
          const folder = typedUri(String(into ?? "")).replace(/\/+$/, "");
          let made = false;
          await acting(async (_, project) => {
            const target = folder || project;
            await ctx.runtime.run(Clone, { project: target, url: String(url ?? "").trim() });
            made = true;
          })(action);
          if (!made || !folder) return;
          await shows({ object, ctx }, folder);
          object.data.chosen = folder;
        },
        stage: acting((ctx, project, { paths }) =>
          ctx.runtime.run(Stage, { project, paths: strings(paths), ask: true }),
        ),
        unstage: acting((ctx, project, { paths }) =>
          ctx.runtime.run(Unstage, { project, paths: strings(paths) }),
        ),
        discard: acting((ctx, project, { paths }) =>
          ctx.runtime.run(Discard, { project, paths: strings(paths), ask: true }),
        ),
        resolve: acting((ctx, project, { paths, side }) =>
          ctx.runtime.run(Resolve, {
            project,
            paths: strings(paths),
            side: side === "theirs" ? "theirs" : "ours",
            ask: true,
          }),
        ),
        commit: acting((ctx, project, { message, staged, amend }) =>
          ctx.runtime.run(Commit, {
            project,
            message: String(message ?? ""),
            ...(staged ? { staged: true } : {}),
            ...(amend ? { amend: true } : {}),
          }),
        ),
        merge: acting(async (ctx, project, { name }) => {
          await ctx.runtime.run(Merge, { project, name: String(name) });
        }),
        abort: acting((ctx, project) => ctx.runtime.run(AbortMerge, { project, ask: true })),
        switch: acting((ctx, project, { name }) =>
          ctx.runtime.run(Switch, { project, name: String(name) }),
        ),
        /** Makes a branch and works in it, as `git switch -c`. */
        branch: acting((ctx, project, { name }) =>
          ctx.runtime.run(Switch, { project, name: String(name), create: true }),
        ),
        deleteBranch: acting((ctx, project, { name }) =>
          ctx.runtime.run(DeleteBranch, { project, name: String(name), ask: true }),
        ),
        sync: acting((ctx, project, { remote }) =>
          ctx.runtime.run(Sync, { project, ...(remote ? { remote: String(remote) } : {}) }),
        ),
        fetch: acting((ctx, project, { remote }) =>
          ctx.runtime.run(Fetch, { project, ...(remote ? { remote: String(remote) } : {}) }),
        ),
        push: acting((ctx, project, { remote }) =>
          ctx.runtime.run(Push, { project, ...(remote ? { remote: String(remote) } : {}) }),
        ),
        pull: acting((ctx, project, { remote }) =>
          ctx.runtime.run(Pull, { project, ...(remote ? { remote: String(remote) } : {}) }),
        ),
        /** Its history to a file, or from one: the person says which. */
        exportBundle: acting((ctx, project) =>
          ctx.runtime.run(ExportBundle, { project, ask: true }),
        ),
        importBundle: acting((ctx, project) =>
          ctx.runtime.run(ImportBundle, { project, ask: true }),
        ),
        addRemote: acting((ctx, project, { name, url }) =>
          ctx.runtime.run(AddRemote, {
            project,
            name: String(name ?? "").trim(),
            url: String(url ?? "").trim(),
          }),
        ),
        removeRemote: acting((ctx, project, { name }) =>
          ctx.runtime.run(RemoveRemote, { project, name: String(name) }),
        ),
        checkpoint: acting((ctx, project) =>
          ctx.runtime.run(TakeCheckpoint, { project, message: "Taken by hand" }),
        ),
        restoreCheckpoint: acting((ctx, project, { id }) =>
          ctx.runtime.run(RestoreCheckpoint, { project, id: String(id) }),
        ),
        /** Another project: the view shows it from now on, and the views that follow its member
         * too, unless it was opened for a project or stays on one. */
        project: async ({ object, input, ctx }) => {
          const project = String((input as { name?: unknown })?.name ?? "");
          await shows({ object, ctx }, project);
          object.data.chosen = project;
          if ((object.params as { project?: string }).project) return;
          if (object.fields.pinned) object.fields.pinned = project;
          else workbench(ctx)?.workOn(projectOf(ctx, project).root, userOf(object));
        },
        /** Its member works in another project, or the view has shown none yet. */
        follow,
        /** Stays on the project shown (`on`), or follows its member again. */
        pin: async (action) => {
          const { object, input } = action;
          object.fields.pinned = input.on === true ? String(object.data.project ?? "") : "";
          await follow(action);
        },
      },
    }),
  ];
};
