// The Problems view (statewalker/statewalker-root#859): a member's (`params.user`, the runtime's
// view hub serves it to that member alone), its data filled as that member through the commands
// (their access holds: the projects they see, the problems of files they read), by the Show
// command and by every action, which run with the member's connection as caller. Its `load` runs
// as the runtime and sets only the labels. When a build moves on, the view is marked `stale` and
// its panel reads it again as its member: that is the builds' status and progress.

import { type CommandScope, Views, viewType, type Workspace } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  CleanBuild,
  ID,
  ListProblems,
  PROBLEMS_PANEL,
  PROBLEMS_TYPE,
  type ProjectProblem,
  problemsView,
} from "./api.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(workspace: Workspace): Promise<Record<string, string>> {
  const t = await workspace.require(L10n).translator(ID);
  return Object.fromEntries(Object.entries(TEXTS).map(([k, english]) => [k, t(k, english)]));
}

/** The view's data, read as the scope's caller. */
export async function dataOf(scope: CommandScope): Promise<Record<string, unknown>> {
  const run = scope.runtime.run.bind(scope.runtime);
  const [{ builds }, { problems }] = await Promise.all([
    run(BuildStatus, {}).catch(() => ({ builds: [] as BuildInfo[] })),
    run(ListProblems, {}).catch(() => ({ problems: [] as ProjectProblem[] })),
  ]);
  return { builds, problems, error: "" };
}

/** Opens (or brings back) the caller's Problems view, filled as the caller. */
export async function showProblems(scope: CommandScope, user: string): Promise<string> {
  const views = scope.workspace.require(Views);
  const id = problemsView(user);
  await views.open({ id, type: PROBLEMS_TYPE, params: user ? { user } : {} });
  await views.update(id, await dataOf(scope));
  return id;
}

export const views = () => {
  /** Runs an action's command as the member, then reads the view again as them; a refusal shows
   * as `error`. */
  const acting =
    (fn: (scope: CommandScope, input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, scope }: ActionContext) => {
      let error = "";
      try {
        await fn(scope, (input ?? {}) as Record<string, unknown>);
      } catch (e) {
        error = failure(e);
      }
      Object.assign(object.data, await dataOf(scope));
      if (error) object.data.error = error;
    };
  return [
    viewType({
      type: PROBLEMS_TYPE,
      data: ["title", "labels", "builds", "problems", "error", "stale"],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        object.data.labels = labels;
        object.data.title = labels["view.title"];
      },
      components: () => [{ id: "root", component: PROBLEMS_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        build: acting((scope, { project, builder, full }) =>
          scope.runtime.run(Build, {
            project: String(project),
            ...(builder ? { builder: String(builder) } : {}),
            ...(full ? { full: true } : {}),
          }),
        ),
        clean: acting((scope, { project, builder }) =>
          scope.runtime.run(CleanBuild, {
            project: String(project),
            ...(builder ? { builder: String(builder) } : {}),
          }),
        ),
      },
    }),
  ];
};
