// The commands of the reports. Each reads and writes as its caller; a report is a job of theirs.

import {
  Access,
  type Ctx,
  command,
  fail,
  isFail,
  type JobInfo,
  Jobs,
  Views,
} from "@statewalker/core.sdk";
import { ListDocuments } from "@statewalker/fragment.collections/api";
import { Model } from "@statewalker/system.agents/api";
import { noModel } from "@statewalker/system.agents/no-model";
import {
  Delete,
  DocumentEditor,
  NewDocument,
  ReadFile,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  ForgetReport,
  ID,
  ListRecipes,
  ListReports,
  type MakeParams,
  MakeReport,
  REPORTS_TYPE,
  RemakeReport,
  RemoveReport,
  type Report,
  ReportJobs,
  RestoreReport,
  RetryReport,
  reportsView,
  SaveReportAs,
  ShowReports,
} from "./api.js";
import { documentsFor, documentsOf, freeFor, nothingSeen, rightsOf, tableOf } from "./make.js";
import { textFor } from "./office.js";
import { madeOf } from "./page.js";
import { allRecipes, allReports, findRecipe, pageFor, reportAt, titleOf } from "./reports.js";
import { sayIn } from "./texts.js";

/** The jobs that make reports, as the caller sees them. */
async function jobsOf(ctx: Ctx): Promise<JobInfo[]> {
  const { workspace: ws, caller } = ctx;
  if (!ws.registry.has(Jobs.id)) return [];
  const all = await ws.require(Jobs).list(caller ? { caller } : {});
  return all.filter((j) => j.fragment === ID);
}
/** Those under way. */
const making = async (ctx: Ctx) => (await jobsOf(ctx)).filter((j) => j.ended === undefined);

/** The caller's that failed, with what each was asked; not one asked for again since. */
async function failedOf(ctx: Ctx, all: JobInfo[]) {
  const failed = all.filter((j) => j.status === "errored" && j.starter === whose(ctx));
  if (!failed.length) return [];
  const asked = await ctx.get(ReportJobs).asked();
  return failed.flatMap((job) => {
    const params = asked[job.id];
    return params ? [{ job, params }] : [];
  });
}
const whose = (ctx: Ctx) => (ctx.caller ? (ctx.runtime.principal().user ?? "") : "");

/** Starts a report as the caller's job. */
async function start(
  ctx: Ctx,
  token: typeof MakeReport | typeof RemakeReport | typeof RetryReport,
  asked: Omit<MakeParams, "uri"> & { uri?: string },
): Promise<{ job: string; uri: string }> {
  const { collection } = asked;
  let found: Awaited<ReturnType<typeof documentsOf>>;
  try {
    found = await documentsOf(ctx, collection);
  } catch (e) {
    if (isFail(e, ListDocuments, "not-found") || isFail(e, ListDocuments, "not-a-collection"))
      return fail(token, "not-found", { collection });
    throw e;
  }
  const recipe = await findRecipe(ctx, asked.recipe);
  if (!recipe) return fail(token, "no-recipe", { recipe: asked.recipe });
  const { registry } = ctx.workspace;
  if (!registry.has(Model.id) || !(await ctx.workspace.requireFor(Model, undefined).ready()))
    return fail(token, "no-model", await noModel(ctx));
  const params = { ...asked, uri: asked.uri ?? pageFor(ctx, asked) };
  const table = recipe.shape === "table" ? true : undefined;
  params.uri = await freeFor(ctx, params, table);
  // refused now, not after the model was asked
  const rights = rightsOf(ctx);
  rights.assert(params.uri, "write");
  if (table) rights.assert(tableOf(params.uri), "write");
  const running = (await making(ctx)).find((j) => j.resources?.includes(params.uri));
  if (running) return fail(token, "busy", { job: running.id });
  const { documents, left } = documentsFor(ctx, found, params.uri);
  if (!documents.length)
    return left.notForAll
      ? fail(token, "not-for-all", { page: params.uri })
      : fail(token, "nothing", {});
  const say = await sayIn(ctx.workspace);
  const job = await ctx.get(ReportJobs).start(titleOf(say, recipe, found.title), params);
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

  command(SaveReportAs, async (ctx, { report: uri, format }) => {
    if (!(await reportAt(ctx, uri))) return fail(SaveReportAs, "not-a-report", { report: uri });
    const { workspace, runtime } = ctx;
    const at = (n: number) => uri.replace(/\.md$/, `${n > 1 ? `-${n}` : ""}.${format}`);
    let n = 1;
    while ((await runtime.run(StatFile, { uri: at(n) })).exists) n++;
    const file = at(n);
    if (!workspace.resource(file).get(DocumentEditor)?.make)
      return fail(SaveReportAs, "no-format", { format });
    // who reads the file reads the report: a path rule may tell the two apart
    if (!(ctx.get(Access).covers?.(uri, file) ?? true))
      return fail(SaveReportAs, "not-for-all", { page: file });
    const text = (await runtime.run(ReadFile, { uri })).text ?? "";
    const { left } = await runtime.run(NewDocument, {
      uri: file,
      markdown: textFor(text, format),
    });
    return { uri: file, ...(left?.length && { left }) };
  }),

  command(RetryReport, async (ctx, { job }) => {
    const failed = (await failedOf(ctx, await jobsOf(ctx))).find((f) => f.job.id === job);
    if (!failed) return fail(RetryReport, "not-failed", {});
    const { collection, recipe, about, uri } = failed.params;
    const started = await start(ctx, RetryReport, {
      collection,
      recipe,
      ...(about && { about }),
      uri,
    });
    await ctx.get(ReportJobs).forget([job]);
    return started;
  }),
  command(ForgetReport, async (ctx, { job }) => {
    const failed = (await failedOf(ctx, await jobsOf(ctx))).some((f) => f.job.id === job);
    if (!failed) return fail(ForgetReport, "not-failed", {});
    await ctx.get(ReportJobs).forget([job]);
    return { job };
  }),

  command(RemoveReport, async (ctx, { report, confirm = true }) => {
    const made = await reportAt(ctx, report);
    if (!made) return fail(RemoveReport, "not-a-report", { report });
    if (
      confirm &&
      !(await confirmed(ctx, {
        title: await ctx.t("remove.title", "Delete the report “{title}”?", { title: made.title }),
        undo: true,
        yes: await ctx.t("remove.yes", "Delete Report"),
      }))
    )
      return { cancelled: true as const };
    const { text = "" } = await ctx.runtime.run(ReadFile, { uri: report });
    await ctx.runtime.run(Delete, { uri: report, confirm: false, notice: false });
    await offerUndo(
      ctx,
      await ctx.t("removed", "Report deleted: {title}", { title: made.title }),
      RestoreReport,
      { report, text },
    );
    return { report };
  }),
  command(RestoreReport, async (ctx, { report, text }) => {
    if (!report.endsWith(".md") || !madeOf(text))
      return fail(RestoreReport, "not-a-report", { report });
    if ((await ctx.runtime.run(StatFile, { uri: report })).exists)
      return fail(RestoreReport, "exists", { report });
    await ctx.runtime.run(WriteFile, { uri: report, text });
    return { report };
  }),

  command(ListReports, async (ctx, { collection }) => {
    const [found, all] = await Promise.all([allReports(ctx, collection), jobsOf(ctx)]);
    const failed = (await failedOf(ctx, all)).filter(
      ({ params }) => !collection || params.collection === collection,
    );
    // each collection's documents as they are now, looked up once for all its reports
    const seen = nothingSeen();
    const now = new Map(
      [...new Set(found.map((r) => r.collection))].map((collection) => [
        collection,
        documentsOf(ctx, collection, seen).catch(() => undefined),
      ]),
    );
    const reports = await Promise.all(
      found.map(async ({ uri, title, recipe, collection, made, sources, csv }): Promise<Report> => {
        const documents = await now.get(collection);
        const is = documents && documentsFor(ctx, documents, uri).sources;
        const state = is === undefined ? "unknown" : is === sources ? "current" : "outdated";
        return { uri, title, recipe, collection, made, state, table: csv !== undefined };
      }),
    );
    return {
      reports,
      failed: failed.map(({ job }) => ({
        job: job.id,
        title: job.title,
        error: job.error ?? "",
      })),
      making: all
        .filter((j) => j.ended === undefined)
        .map((j) => ({ job: j.id, title: j.title, uri: j.resources?.[0] ?? "" })),
    };
  }),

  command(
    ShowReports,
    async (ctx) => {
      const user = whose(ctx);
      return {
        surfaceId: await ctx
          .get(Views)
          .open({ id: reportsView(user), type: REPORTS_TYPE, params: { user } }),
      };
    },
    { menu: { menu: "view", order: 3, icon: "file-check" } },
  ),
];
