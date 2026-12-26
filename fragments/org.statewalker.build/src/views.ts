// The Problems view (statewalker/statewalker-root#859): a member's (`params.user`, the runtime's
// view hub serves it to that member alone), its data filled as that member through the commands
// (their access holds: the projects they see, the problems of files they read), by the Show
// command and by every action, which run with the member's connection as caller. Its `load` runs
// as the runtime and sets only the labels and the builds' version. When a build moves on, the
// builds announce `BuildsChanged` (ADR fragment-declaration-api): the view reloads, its `stale`
// moves on, and its panel reads it again as its member: that is the builds' status and progress.

import { type Ctx, Views, viewType } from "@statewalker/core.sdk";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  BuildsChanged,
  CleanBuild,
  ListProblems,
  PROBLEMS_PANEL,
  PROBLEMS_TYPE,
  type ProjectProblem,
  problemsView,
} from "./api.js";
import { buildsOf } from "./builds.js";
import { TEXTS } from "./texts.js";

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

/** The view's data, read as the context's caller. */
export async function dataOf(ctx: Ctx): Promise<Record<string, unknown>> {
  const run = ctx.runtime.run.bind(ctx.runtime);
  const [{ builds }, { problems }] = await Promise.all([
    run(BuildStatus, {}).catch(() => ({ builds: [] as BuildInfo[] })),
    run(ListProblems, {}).catch(() => ({ problems: [] as ProjectProblem[] })),
  ]);
  return { builds, problems, error: "" };
}

/** Opens (or brings back) the caller's Problems view, filled as the caller. */
export async function showProblems(ctx: Ctx, user: string): Promise<string> {
  const views = ctx.get(Views);
  const id = problemsView(user);
  const surfaceId = await views.open({ id, type: PROBLEMS_TYPE, params: user ? { user } : {} });
  await views.update(id, await dataOf(ctx));
  return surfaceId;
}

export const views = () => {
  /** Runs an action's command as the member, then reads the view again as them; a refusal shows
   * as `error`. */
  const acting =
    (fn: (ctx: Ctx, input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, ctx }: ActionContext) => {
      let error = "";
      try {
        await fn(ctx, (input ?? {}) as Record<string, unknown>);
      } catch (e) {
        error = failure(e);
      }
      Object.assign(object.data, await dataOf(ctx));
      if (error) object.data.error = error;
    };
  return [
    viewType({
      type: PROBLEMS_TYPE,
      title: "Problems",
      icon: "alert",
      on: [BuildsChanged],
      data: ["title", "labels", "builds", "problems", "error", "stale"],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        object.data.labels = labels;
        object.data.title = labels["view.title"];
        // the builds moved on since its panel read it (as its member): it reads it again
        const version = buildsOf(ctx.workspace).version;
        if (version) object.data.stale = version;
      },
      components: () => [{ id: "root", component: PROBLEMS_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        build: acting((ctx, { project, builder, full }) =>
          ctx.runtime.run(Build, {
            project: String(project),
            ...(builder ? { builder: String(builder) } : {}),
            ...(full ? { full: true } : {}),
          }),
        ),
        clean: acting((ctx, { project, builder }) =>
          ctx.runtime.run(CleanBuild, {
            project: String(project),
            ...(builder ? { builder: String(builder) } : {}),
          }),
        ),
      },
    }),
  ];
};
