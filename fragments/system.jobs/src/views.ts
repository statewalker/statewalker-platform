// The Jobs views (statewalker/statewalker-root#880): a member's Jobs list and a member's view of
// one job, each with `params.user` (the runtime's view hub serves it to that member alone). Their
// data is filled as that member through the commands (they see their own jobs, an admin all), by
// the commands that open them and by every action, which run with the member's connection as
// caller; `load` runs as the runtime and sets only the labels and the `stale` mark. Each reloads
// on `JobsChanged` (start.ts announces every job change), which marks it `stale`: its panel reads
// it again as its member, so nobody is sent what they may not see. A job's view is marked only
// when its own job moved on, and reads only the log lines after the last stamp it has.

import { type Ctx, type JobDetail, type JobInfo, Jobs, viewType } from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  CancelJob,
  GetJob,
  JOB_PANEL,
  JOB_TYPE,
  JOBS_PANEL,
  JOBS_TYPE,
  JobsChanged,
  ListJobs,
  OpenJob,
} from "./api.js";
import { ASKED, TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];
type ViewObject = ActionContext["object"];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)]),
    ),
  );
}

/** The Jobs list's data, read as the context's caller. */
export async function listOf(ctx: Ctx): Promise<Record<string, unknown>> {
  const { jobs } = await ctx.runtime.run(ListJobs, {});
  return { jobs, error: "" };
}

/** A job's view data after `before` (what it shows now): the log lines after its stamp joined
 * to those it has, read as the context's caller. */
export async function jobOf(
  ctx: Ctx,
  job: string,
  before?: JobDetail,
): Promise<Record<string, unknown>> {
  const since = before?.id === job ? before.stamp : 0;
  const read = await ctx.runtime.run(GetJob, { job, since });
  const log = since ? [...(before?.log ?? []), ...read.log] : read.log;
  return { job: { ...read, log }, title: read.title, error: "" };
}

/** Marks `object` stale: its panel reads it again as its member. */
const mark = (object: ViewObject) => {
  object.data.stale = Math.max(Number(object.data.stale ?? 0) + 1, Date.now());
};

export const views = () => {
  /** Runs an action's command as the member, then reads the view again as them; a refusal shows
   * as `error`. */
  const acting =
    (
      fn: (ctx: Ctx, input: Record<string, unknown>, object: ViewObject) => Promise<unknown>,
      read: (object: ViewObject, ctx: Ctx) => Promise<object>,
    ) =>
    async ({ object, input, ctx }: ActionContext) => {
      let error = "";
      try {
        await fn(ctx, (input ?? {}) as Record<string, unknown>, object);
      } catch (e) {
        error = failure(e);
      }
      try {
        Object.assign(object.data, await read(object, ctx));
      } catch (e) {
        error ||= failure(e);
      }
      if (error) object.data.error = error;
    };
  const readList = (_o: ViewObject, ctx: Ctx) => listOf(ctx);
  const readJob = (o: ViewObject, ctx: Ctx) =>
    jobOf(ctx, String(o.params?.job ?? ""), o.data.job as JobDetail | undefined);
  /** Cancels a job once the member said yes, in the workbench's dialog, on their own page. */
  const askCancel = async (ctx: Ctx, user: string | undefined, job: string, title: string) => {
    const t = (key: string) => ctx.t(key, ASKED[key] ?? "", { title });
    const answer = await ctx.get(Workbench).ask({
      ...(user ? { answeredBy: user } : {}),
      title: await t("cancel.title"),
      message: await t("cancel.message"),
      choices: [
        { id: "yes", label: await t("cancel.yes"), variant: "destructive" },
        { id: "cancel", label: await t("cancel.no") },
      ],
    });
    if (answer.choice === "yes") await ctx.runtime.run(CancelJob, { job });
  };
  /** The same WITHOUT waiting for the answer: a view does nothing else while an action of it runs,
   * and would show the job as it was until then. Its end reaches the view as any job change. */
  const cancel = (ctx: Ctx, job: unknown, shown: readonly (JobInfo | undefined)[]) => {
    const title = shown.find((j) => j?.id === job)?.title ?? String(job);
    const user = ctx.runtime.principal().user;
    void askCancel(ctx, user, String(job), title).catch((e) =>
      ctx.get(Workbench).notify("error", failure(e), user ? { user } : {}),
    );
  };
  return [
    viewType({
      type: JOBS_TYPE,
      title: "Jobs",
      icon: "activity",
      // under the work: its progress is followed, not worked in
      place: { zone: "below", height: 240 },
      on: [JobsChanged],
      data: ["labels", "jobs", "member", "error", "stale"],
      async load(object, ctx) {
        object.data.labels = await labelsOf(ctx);
        object.data.member = String(object.params?.user ?? "");
        // any job's change may be one of the member's
        mark(object);
      },
      components: () => [{ id: "root", component: JOBS_PANEL }],
      actions: {
        refresh: acting(async () => {}, readList),
        cancel: async ({ object, input, ctx }) =>
          cancel(ctx, input?.job, (object.data.jobs ?? []) as JobInfo[]),
        // the job's view, open before or not, comes to the front on the page that asks (`page`)
        open: acting(async (ctx, { job, page }) => {
          const opened = await ctx.runtime.run(OpenJob, { job: String(job) });
          const user = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).user;
          ctx.get(Workbench).focusOutput(opened, { user, page });
        }, readList),
      },
    }),
    viewType({
      type: JOB_TYPE,
      title: "Job",
      icon: "activity",
      // with the jobs already open, else right of the list it is chosen from
      place: [
        { beside: JOB_TYPE, side: "tab" },
        { beside: JOBS_TYPE, side: "end" },
        { zone: "below", height: 240 },
      ],
      on: [JobsChanged],
      data: ["labels", "job", "error", "stale", "seen"],
      async load(object, ctx) {
        object.data.labels = await labelsOf(ctx);
        const shown = object.data.job as JobDetail | undefined;
        // the job's title once read as the member (its tab's), the view type's until then
        if (shown?.title) object.data.title = shown.title;
        // its own job moved on (as the runtime sees it: only whether it changed, nothing of it
        // is sent): its panel reads it again as the member. A fingerprint, not `updated` alone:
        // a fragment's own jobs (a `JobSource`) may change their wait or status and keep it
        const job = String(object.params?.job ?? "");
        const seen = await ctx
          .get(Jobs)
          .get(job, { since: Number.MAX_SAFE_INTEGER })
          .then(
            (j) =>
              JSON.stringify([
                j.status,
                j.waitsOn ?? null,
                j.cancelling ?? false,
                j.progress ?? null,
                j.stamp,
                j.updated,
                j.ended ?? null,
              ]),
            () => undefined,
          );
        if (seen !== undefined && seen !== object.data.seen) {
          if (object.data.seen !== undefined) mark(object);
          object.data.seen = seen;
        }
      },
      components: () => [{ id: "root", component: JOB_PANEL }],
      actions: {
        refresh: acting(async () => {}, readJob),
        cancel: async ({ object, ctx }) =>
          cancel(ctx, object.params?.job, [object.data.job as JobInfo | undefined]),
      },
    }),
  ];
};
