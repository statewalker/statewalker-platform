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
  Projects,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { ProjectChanges } from "@statewalker/system.files/api";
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

/** Opens (or brings back) the caller's view of `project`, filled as the caller. */
export async function showHistory(ctx: Ctx, user: string, project: string) {
  const views = ctx.get(Views);
  const id = historyView(user, project);
  const surfaceId = await views.open({
    id,
    type: HISTORY_TYPE,
    params: { ...(user ? { user } : {}), project },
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
      const project = String(
        object.data.project ?? (object.params as { project?: string }).project,
      );
      const given = (input ?? {}) as Record<string, unknown>;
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
  return [
    viewType({
      type: HISTORY_TYPE,
      title: "Git",
      icon: "git-branch",
      // under the explorer: committing goes on beside the editors, never over them
      place: { zone: "side" },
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
      ],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        const project = String((object.params as { project?: string })?.project ?? "");
        object.data.labels = labels;
        // the tab's title: the type's ("Git", translated as `views.history`) and the project
        object.data.title = `${object.data.title ?? labels["view.title"]}: ${project}`;
        object.data.project ??= project;
      },
      components: () => [{ id: "root", component: GIT_PANEL }],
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
        /** Another project: the view shows it from now on. */
        project: async ({ object, input, ctx }) => {
          const project = String((input as { name?: unknown })?.name ?? "");
          Object.assign(object.data, await dataOf(ctx, project));
          watch(ctx, object.id, projectOf(ctx, project).root);
        },
      },
    }),
  ];
};
