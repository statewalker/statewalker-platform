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
  Projects,
  shownPath,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { ProjectChanges } from "@statewalker/system.files/api";
import { ProjectChosen, Workbench, type WorkbenchApi } from "@statewalker/system.workbench/api";
import {
  type Branches,
  type Checkpoint,
  Commit,
  type CommitInfo,
  CreateBranch,
  Diff,
  GetStatus,
  GIT_PANEL,
  HISTORY_TYPE,
  historyView,
  Init,
  ListBranches,
  ListCheckpoints,
  ListRemotes,
  Log,
  Pull,
  Push,
  type Remote,
  Restore,
  RestoreCheckpoint,
  type Status,
  Switch,
  TakeCheckpoint,
} from "./api.js";
import { projectOf } from "./project.js";
import { TEXTS } from "./texts.js";
import { compares, compareWithHead } from "./versions.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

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
  const mounts = workspace.mounts();
  const roots = new Set(mounts.map((m) => m.root));
  const folders = workspace.registry.has(Projects.id)
    ? (await ctx.get(Projects).list(caller ? { caller } : {}))
        .map((p) => p.uri)
        .filter((uri) => !roots.has(uri))
    : [];
  return [...mounts.map((m) => m.name), ...folders.sort()];
}

/** The workbench, where the application has one: it knows the project a member works in. */
const workbench = ({ workspace }: Ctx): WorkbenchApi | undefined =>
  workspace.registry.has(Workbench.id) ? workspace.require(Workbench) : undefined;

/** The project a view shows that was opened for none: the one it stays on (`pinned`), the one its
 * member works in, the one it shows (`shown`), or the first; undefined with no storage at all. A
 * project's folder in a storage kept in one repository is that repository's. */
async function followed(
  ctx: Ctx,
  user: string,
  { pinned, shown }: { pinned?: unknown; shown?: unknown } = {},
): Promise<string | undefined> {
  const projects = await projectsOf(ctx);
  const mounts = ctx.workspace.mounts();
  const uri = workbench(ctx)?.projectOf(user);
  const works = mounts.find((m) => m.root === uri)?.name ?? uri;
  const found = [pinned, works, shown].find((p) => typeof p === "string" && projects.includes(p));
  // the one shown already stays: chosen in this view, perhaps, to make a repository of it
  if (typeof found !== "string" || found !== works || found === pinned || found === shown)
    return (found as string | undefined) ?? projects[0];
  const around = mounts.find((m) => found.startsWith(`${m.root}/`))?.name;
  const tracked = (project: string) =>
    ctx.runtime.run(GetStatus, { project }).then(
      () => true,
      () => false,
    );
  return around && !(await tracked(found)) && (await tracked(around)) ? around : found;
}

/** The history views open per workspace (id -> its project's folder URI), and the change
 * stream's subscription that marks them stale. */
const open = new WeakMap<Workspace, Map<string, string>>();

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
      const hub = workspace.require(Views);
      workspace.require(ProjectChanges).subscribe((batch) => {
        for (const [view, at] of known) {
          if (!batch.uris.some((u) => u === at || u.startsWith(`${at}/`))) continue;
          hub.update(view, { stale: batch.seq }).catch(() => known.delete(view)); // closed meanwhile
        }
      });
    }
  }
  views.set(id, root);
}

/** The view's data, read as the scope's caller: what their commands answer them. */
export async function dataOf(
  ctx: Ctx,
  project: string,
  selected = "",
): Promise<Record<string, unknown>> {
  const run = ctx.runtime.run.bind(ctx.runtime);
  const projects = await projectsOf(ctx);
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
        run(Log, { project, max: 100 }).catch(() => empty),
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
  const inList = status?.entries.some((e) => e.path === selected);
  const diff =
    repository && selected && inList
      ? (await run(Diff, { project, path: selected }).catch(() => ({ text: "" }))).text
      : "";
  return {
    project,
    projects,
    repository,
    status,
    commits: log.commits,
    branches,
    remotes: remotes.remotes,
    checkpoints: checkpoints.checkpoints,
    selected: inList ? selected : "",
    diff,
    comparable: compares(ctx),
    error,
  };
}

/** Opens (or brings back) the caller's view of `project`, filled as the caller; with none named,
 * their view that follows the project they work in. Undefined when there is none to show. */
export async function showHistory(ctx: Ctx, user: string, name?: string) {
  const views = ctx.get(Views);
  const id = historyView(user, name ?? "");
  const shown = await views.get(id);
  const at = { pinned: shown?.fields.pinned, shown: shown?.data.project };
  const project = name ?? (await followed(ctx, user, at));
  if (!project) return undefined;
  const surfaceId = await views.open({
    id,
    type: HISTORY_TYPE,
    params: { ...(user ? { user } : {}), ...(name ? { project: name } : {}) },
  });
  await views.update(id, await dataOf(ctx, project));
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
      let error = "";
      try {
        await fn(ctx, project, given);
      } catch (e) {
        error = failure(e);
      }
      const selected = String(given.path ?? object.data.selected ?? "");
      Object.assign(object.data, await dataOf(ctx, project, selected));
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
    const at = { pinned: object.fields.pinned, shown: object.data.project };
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
        "repository",
        "status",
        "commits",
        "branches",
        "remotes",
        "checkpoints",
        "selected",
        "diff",
        "comparable",
        "error",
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
      readerActions: ["refresh", "select", "follow", "project", "pin"],
      actions: {
        refresh: acting(async () => {}),
        select: acting(async () => {}),
        compare: acting((ctx, project, { path, page }) =>
          compareWithHead(ctx, project, String(path), page as string | undefined),
        ),
        init: acting((ctx, project) => ctx.runtime.run(Init, { project })),
        commit: acting((ctx, project, { message }) =>
          ctx.runtime.run(Commit, { project, message: String(message ?? "") }),
        ),
        restore: acting((ctx, project, { path }) =>
          ctx.runtime.run(Restore, { project, paths: [String(path)] }),
        ),
        switch: acting((ctx, project, { name }) =>
          ctx.runtime.run(Switch, { project, name: String(name) }),
        ),
        branch: acting((ctx, project, { name }) =>
          ctx.runtime.run(CreateBranch, { project, name: String(name) }),
        ),
        push: acting((ctx, project, { remote }) =>
          ctx.runtime.run(Push, { project, remote: String(remote ?? "origin") }),
        ),
        pull: acting((ctx, project, { remote }) =>
          ctx.runtime.run(Pull, { project, remote: String(remote ?? "origin") }),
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
