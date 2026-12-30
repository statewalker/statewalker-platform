// The Tests view: a member's (`params.user`), its data read as that member by the Show command and
// by every action. When a build moves on (the tests' are builds) it reloads, its `stale` moves on,
// and its panel reads it again as its member, as the Problems view does.

import { type Ctx, Views, viewType, type Workspace } from "@statewalker/core.sdk";
import { type BuildInfo, BuildsChanged } from "@statewalker/fragment.build/api";
import { type ProjectFileResult, RunTests, TESTS_PANEL, TESTS_TYPE, testsView } from "./api.js";
import { resultsOf, testBuilds } from "./commands.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

/** What the view shows: the projects with tests, and what their files said. */
export interface TestsData {
  projects: Pick<BuildInfo, "project" | "name" | "state">[];
  files: ProjectFileResult[];
  error: string;
}

async function dataOf(ctx: Ctx): Promise<TestsData> {
  const builds = await testBuilds(ctx);
  return {
    projects: builds.map(({ project, name, state }) => ({ project, name, state })),
    files: await resultsOf(
      ctx,
      builds.map((b) => b.project),
    ),
    error: "",
  };
}

export async function showTests(ctx: Ctx, user: string): Promise<string> {
  const views = ctx.get(Views);
  const id = testsView(user);
  const surfaceId = await views.open({ id, type: TESTS_TYPE, params: user ? { user } : {} });
  await views.update(id, { ...(await dataOf(ctx)) });
  return surfaceId;
}

const moves = new WeakMap<Workspace, number>();

export const views = () => {
  const acting =
    (fn: (ctx: Ctx, input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, ctx }: ActionContext) => {
      let error = "";
      try {
        await fn(ctx, (input ?? {}) as Record<string, unknown>);
      } catch (e) {
        error = String((e as Error)?.message ?? e);
      }
      Object.assign(object.data, await dataOf(ctx), { error });
    };
  return [
    viewType({
      type: TESTS_TYPE,
      title: "Tests",
      icon: "list-checks",
      on: [BuildsChanged],
      data: ["title", "labels", "projects", "files", "error", "stale"],
      async load(object, ctx) {
        const labels = Object.fromEntries(
          await Promise.all(
            Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)]),
          ),
        );
        object.data.labels = labels;
        object.data.title = labels["view.title"];
        const moved = (moves.get(ctx.workspace) ?? 0) + 1;
        moves.set(ctx.workspace, moved);
        object.data.stale = moved;
      },
      components: () => [{ id: "root", component: TESTS_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        run: acting((ctx, { project }) => ctx.runtime.run(RunTests, { project: String(project) })),
      },
    }),
  ];
};
