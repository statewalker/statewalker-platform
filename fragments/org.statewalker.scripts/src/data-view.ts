// The Data view (statewalker/statewalker-root#1148): the tables and the blobs that a project's
// scripts keep, and a query. A member's, read as that member, as the Scripts view is (views.ts).

import { type Contribution, type Ctx, Views, viewType } from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  ChangeData,
  CopyData,
  DATA_PANEL,
  DATA_TYPE,
  DeleteBlob,
  dataView,
  EraseData,
  ListData,
  QueryData,
  ScriptsChanged,
} from "./api.js";
import { scriptProjects, whose } from "./commands.js";
import { TEXTS } from "./texts.js";
import {
  type ActionContext,
  currentOf,
  labelsOf,
  memberOf,
  mineChosen,
  movesOf,
  turned,
} from "./views.js";

/** What a project's scripts keep, read as the caller. */
async function kept(ctx: Ctx, wanted?: string): Promise<Record<string, unknown>> {
  const projects = (await scriptProjects(ctx)).map(({ uri, name }) => ({ uri, name }));
  const project = (projects.find((p) => p.uri === wanted) ?? projects[0])?.uri;
  if (!project) return { projects, project: "", tables: [], blobs: [] };
  return { projects, project, ...(await ctx.runtime.run(ListData, { project })) };
}

/** Opens (or brings back) the caller's Data view. */
export async function showData(ctx: Ctx, user: string, project?: string): Promise<string> {
  const views = ctx.get(Views);
  const id = dataView(user);
  const surfaceId = await views.open({ id, type: DATA_TYPE, params: user ? { user } : {} });
  await views.update(id, {
    ...(await kept(ctx, project)),
    error: "",
    seen: currentOf(ctx, user),
  });
  return surfaceId;
}

/** Whether the caller's person agrees to lose it: asked on their page. */
async function agreed(ctx: Ctx, what: "erase" | "delete", name: string): Promise<boolean> {
  const text = (key: keyof typeof TEXTS) => ctx.t(key, TEXTS[key], { name });
  const user = whose(ctx);
  const { choice } = await ctx.get(Workbench).ask({
    ...(user && { answeredBy: user }),
    title: await text(`${what}.title`),
    message: await text(`${what}.message`),
    choices: [
      { id: "yes", label: await text(`${what}.ok`), variant: "destructive" },
      { id: "cancel", label: await text("dialog.cancel") },
    ],
  });
  return choice === "yes";
}

/** The Data view's type. */
export const dataViews = (): Contribution[] => {
  /** Runs an action as the member, then reads the view again as them; a refusal shows as `error`. */
  const acting =
    (
      act: (
        ctx: Ctx,
        project: string,
        input: Record<string, unknown>,
      ) => Promise<Record<string, unknown> | undefined>,
    ) =>
    async ({ object, input, ctx }: ActionContext) => {
      const { data } = object;
      const given = (input ?? {}) as Record<string, unknown>;
      const project = (await turned(ctx, memberOf(object), given, data.project)) ?? "";
      let more: Record<string, unknown> = {};
      let error = "";
      try {
        more = (await act(ctx, project, given)) ?? {};
      } catch (e) {
        error = String((e as Error)?.message ?? e);
      }
      // the answer of another project's query is not this one's
      const answer = project === data.project ? {} : { answer: null };
      Object.assign(data, await kept(ctx, project), answer, more, {
        error,
        seen: currentOf(ctx, memberOf(object)),
      });
    };
  return [
    viewType({
      type: DATA_TYPE,
      title: "Scripts' data",
      icon: "database",
      on: [ScriptsChanged, mineChosen],
      data: [
        "title",
        "labels",
        "projects",
        "project",
        "tables",
        "blobs",
        "answer",
        "error",
        "stale",
        "current",
        "seen",
      ],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        object.data.labels = labels;
        object.data.title = labels["data.title"];
        object.data.stale = movesOf(ctx.workspace);
        object.data.current = currentOf(ctx, memberOf(object));
      },
      components: () => [{ id: "root", component: DATA_PANEL }],
      actions: {
        /** Reads the view again, on the project given, or (`follow`) the one worked in now. */
        show: acting(async () => undefined),
        query: acting(async (ctx, project, { sql }) => ({
          answer: await ctx.runtime.run(QueryData, { project, sql: String(sql ?? "") }),
        })),
        change: acting(async (ctx, project, { sql }) => ({
          answer: await ctx.runtime.run(ChangeData, { project, sql: String(sql ?? "") }),
        })),
        delete: acting(async (ctx, project, { key }) => {
          if (await agreed(ctx, "delete", String(key)))
            await ctx.runtime.run(DeleteBlob, { project, key: String(key) });
          return undefined;
        }),
        copy: acting(async (ctx, project, { from }) => {
          await ctx.runtime.run(CopyData, { project, from: String(from) });
          return undefined;
        }),
        erase: acting(async (ctx, project) => {
          const { name = "" } = (await scriptProjects(ctx)).find((p) => p.uri === project) ?? {};
          if (!(await agreed(ctx, "erase", name))) return undefined;
          await ctx.runtime.run(EraseData, { project });
          return { answer: null };
        }),
      },
    }),
  ];
};
