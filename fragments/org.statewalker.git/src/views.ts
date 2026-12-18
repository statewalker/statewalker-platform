// The history view (statewalker/statewalker-root#858): a member's view of a project's history,
// its id per member and project, `params.user` its audience (the runtime's view hub serves it to
// that member alone, statewalker-platform#324). Its `load` runs as the runtime, which knows no
// member's path rules, so it sets only the labels: the data is filled as the member, through the
// commands (their access holds), by the Show command and by every action, which run with the
// member's connection as caller. One component of the client half (`GitPanel`) draws it.

import {
  type CommandScope,
  Projects,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { ProjectChanges } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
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
  ID,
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
import { projectOf } from "./repo.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(workspace: Workspace): Promise<Record<string, string>> {
  const t = await workspace.require(L10n).translator(ID);
  return Object.fromEntries(Object.entries(TEXTS).map(([k, english]) => [k, t(k, english)]));
}

/** What the view offers to show: every mount by its name, and every project folder (#857) the
 * caller sees inside one, by its URI. */
async function projectsOf(scope: CommandScope): Promise<string[]> {
  const { workspace, caller } = scope;
  const mounts = workspace.mounts();
  const roots = new Set(mounts.map((m) => m.root));
  const folders = workspace.registry.has(Projects.id)
    ? (await workspace.require(Projects).list(caller ? { caller } : {}))
        .map((p) => p.uri)
        .filter((uri) => !roots.has(uri))
    : [];
  return [...mounts.map((m) => m.name), ...folders.sort()];
}

/** The history views open per workspace (id -> its project's folder URI), and the change
 * stream's subscription that marks them stale. */
const open = new WeakMap<Workspace, Map<string, string>>();

/** A history view is stale once the change stream (#857) touches its project's files: its panel
 * reads it again, as its member (the stream itself is read as the runtime, and only says when). */
function watch(workspace: Workspace, id: string, root: string) {
  let views = open.get(workspace);
  if (!views) {
    views = new Map();
    open.set(workspace, views);
    if (workspace.registry.has(ProjectChanges.id)) {
      const known = views;
      workspace.require(ProjectChanges).subscribe((batch) => {
        for (const [view, at] of known) {
          if (!batch.uris.some((u) => u === at || u.startsWith(`${at}/`))) continue;
          workspace
            .require(Views)
            .update(view, { stale: batch.seq })
            .catch(() => known.delete(view)); // closed meanwhile
        }
      });
    }
  }
  views.set(id, root);
}

/** The view's data, read as the scope's caller: what their commands answer them. */
export async function dataOf(
  scope: CommandScope,
  project: string,
  selected = "",
): Promise<Record<string, unknown>> {
  const run = scope.runtime.run.bind(scope.runtime);
  const projects = await projectsOf(scope);
  let status: Status | null = null;
  let error = "";
  try {
    status = await run(GetStatus, { project });
  } catch (e) {
    error = /not a repository/.test(failure(e)) ? "" : failure(e);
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
    error,
  };
}

/** Opens (or brings back) the caller's view of `project`, filled as the caller. */
export async function showHistory(scope: CommandScope, user: string, project: string) {
  const views = scope.workspace.require(Views);
  const id = historyView(user, project);
  await views.open({ id, type: HISTORY_TYPE, params: { ...(user ? { user } : {}), project } });
  await views.update(id, await dataOf(scope, project));
  watch(scope.workspace, id, projectOf(scope, project).root);
  return id;
}

export const views = () => {
  /** Runs an action's commands as the member, then reads the view's data again as them; a
   * refusal shows as `error`. */
  const acting =
    (
      fn: (
        scope: CommandScope,
        project: string,
        input: Record<string, unknown>,
      ) => Promise<unknown>,
    ) =>
    async ({ object, input, scope }: ActionContext) => {
      const project = String(
        object.data.project ?? (object.params as { project?: string }).project,
      );
      const given = (input ?? {}) as Record<string, unknown>;
      let error = "";
      try {
        await fn(scope, project, given);
      } catch (e) {
        error = failure(e);
      }
      const selected = String(given.path ?? object.data.selected ?? "");
      Object.assign(object.data, await dataOf(scope, project, selected));
      if (error) object.data.error = error;
    };
  return [
    viewType({
      type: HISTORY_TYPE,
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
        "error",
        "stale",
      ],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        const project = String((object.params as { project?: string })?.project ?? "");
        object.data.labels = labels;
        object.data.title = `${labels["view.title"]}: ${project}`;
        object.data.project ??= project;
      },
      components: () => [{ id: "root", component: GIT_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        select: acting(async () => {}),
        init: acting((scope, project) => scope.runtime.run(Init, { project })),
        commit: acting((scope, project, { message }) =>
          scope.runtime.run(Commit, { project, message: String(message ?? "") }),
        ),
        restore: acting((scope, project, { path }) =>
          scope.runtime.run(Restore, { project, paths: [String(path)] }),
        ),
        switch: acting((scope, project, { name }) =>
          scope.runtime.run(Switch, { project, name: String(name) }),
        ),
        branch: acting((scope, project, { name }) =>
          scope.runtime.run(CreateBranch, { project, name: String(name) }),
        ),
        push: acting((scope, project, { remote }) =>
          scope.runtime.run(Push, { project, remote: String(remote ?? "origin") }),
        ),
        pull: acting((scope, project, { remote }) =>
          scope.runtime.run(Pull, { project, remote: String(remote ?? "origin") }),
        ),
        checkpoint: acting((scope, project) =>
          scope.runtime.run(TakeCheckpoint, { project, message: "Taken by hand" }),
        ),
        restoreCheckpoint: acting((scope, project, { id }) =>
          scope.runtime.run(RestoreCheckpoint, { project, id: String(id) }),
        ),
        /** Another project: the view shows it from now on. */
        project: async ({ object, input, scope }) => {
          const project = String((input as { name?: unknown })?.name ?? "");
          Object.assign(object.data, await dataOf(scope, project));
          watch(scope.workspace, object.id, projectOf(scope, project).root);
        },
      },
    }),
  ];
};
