// The commands of the reports. Each reads and writes as its caller; a report is a job of theirs.

import { type Ctx, command, fail, isFail, type JobInfo, Jobs, Views } from "@statewalker/core.sdk";
import { GetCollection } from "@statewalker/fragment.collections/api";
import { Model } from "@statewalker/system.agents/api";
import {
  ID,
  ListRecipes,
  ListReports,
  type MakeParams,
  MakeReport,
  REPORTS_TYPE,
  RemakeReport,
  type Report,
  ReportJobs,
  reportsView,
  ShowReports,
} from "./api.js";
import { documentsFor, freeFor } from "./make.js";
import { allRecipes, allReports, findRecipe, pageFor, reportAt, titleOf } from "./reports.js";
import { sayIn } from "./texts.js";

/** The reports being made, as the caller sees the jobs. */
async function making(ctx: Ctx): Promise<JobInfo[]> {
  const { workspace: ws, caller } = ctx;
  if (!ws.registry.has(Jobs.id)) return [];
  const all = await ws.require(Jobs).list(caller ? { caller } : {});
  return all.filter((j) => j.fragment === ID && j.ended === undefined);
}

/** Starts a report as the caller's job. */
async function start(
  ctx: Ctx,
  token: typeof MakeReport | typeof RemakeReport,
  asked: Omit<MakeParams, "uri"> & { uri?: string },
): Promise<{ job: string; uri: string }> {
  const { collection } = asked;
  let title: string;
  try {
    ({ title } = await ctx.runtime.run(GetCollection, { collection }));
  } catch (e) {
    if (isFail(e, GetCollection, "not-found") || isFail(e, GetCollection, "not-a-collection"))
      return fail(token, "not-found", { collection });
    throw e;
  }
  const recipe = await findRecipe(ctx, asked.recipe);
  if (!recipe) return fail(token, "no-recipe", { recipe: asked.recipe });
  const { registry } = ctx.workspace;
  if (!registry.has(Model.id) || !(await ctx.workspace.requireFor(Model, undefined).ready()))
    return fail(token, "no-model", {});
  const params = { ...asked, uri: asked.uri ?? pageFor(ctx, asked) };
  params.uri = await freeFor(ctx, params);
  const running = (await making(ctx)).find((j) => j.resources?.includes(params.uri));
  if (running) return fail(token, "busy", { job: running.id });
  const { documents } = await documentsFor(ctx, collection, params.uri);
  if (!documents.length) return fail(token, "nothing", {});
  const say = await sayIn(ctx.workspace);
  const job = await ctx.get(ReportJobs).start(titleOf(say, recipe, title), params);
  return { job, uri: params.uri };
}

export const commands = () => [
  command(ListRecipes, async (ctx) => ({
    recipes: await allRecipes(ctx, await sayIn(ctx.workspace)),
  })),

  command(MakeReport, (ctx, { collection, recipe, about }) =>
    start(ctx, MakeReport, { collection, recipe, ...(about?.trim() && { about: about.trim() }) }),
  ),

  command(RemakeReport, async (ctx, { report: uri }) => {
    const made = await reportAt(ctx, uri);
    if (!made) return fail(RemakeReport, "not-a-report", { report: uri });
    const { collection, recipe, about } = made;
    return start(ctx, RemakeReport, { collection, recipe, ...(about && { about }), uri });
  }),

  command(ListReports, async (ctx, { collection }) => {
    const [found, jobs] = await Promise.all([allReports(ctx, collection), making(ctx)]);
    /** The fingerprint of each collection's documents now, asked once for each page's readers. */
    const now = new Map<string, Promise<string | undefined>>();
    const reports = await Promise.all(
      found.map(async ({ uri, title, recipe, collection, made, sources }): Promise<Report> => {
        const key = `${collection}\n${uri}`;
        const current =
          now.get(key) ??
          documentsFor(ctx, collection, uri).then(
            (d) => d.sources,
            () => undefined,
          );
        now.set(key, current);
        const is = await current;
        const state = is === undefined ? "unknown" : is === sources ? "current" : "outdated";
        return { uri, title, recipe, collection, made, state };
      }),
    );
    return {
      reports,
      making: jobs.map((j) => ({ job: j.id, title: j.title, uri: j.resources?.[0] ?? "" })),
    };
  }),

  command(
    ShowReports,
    async (ctx) => {
      const user = ctx.caller ? (ctx.runtime.principal().user ?? "") : "";
      return {
        surfaceId: await ctx
          .get(Views)
          .open({ id: reportsView(user), type: REPORTS_TYPE, params: { user } }),
      };
    },
    { menu: { menu: "view", group: "assistant", order: 3, icon: "file-check" } },
  ),
];
