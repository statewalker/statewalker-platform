// What the jobs fragment's runtime half hears once the app runtime assembled its workspace
// (statewalker/statewalker-root#880): every job change is announced as `JobsChanged`, which
// reloads the open Jobs views (each marked stale: its panel reads it again as its member, so
// nobody is sent what they may not see), and a job that ends notifies its starter alone (the
// workbench's per-member notifications), with a button that opens the job's view. The files a job
// works on are announced as `FileInfoChanged` (files.ts).

import { type Ctx, type JobEvent, Jobs } from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, JobsChanged, OpenJob } from "./api.js";
import { announceProgress } from "./files.js";
import { ENDED } from "./texts.js";

const LEVEL = { complete: "success", errored: "error", cancelled: "warning" } as const;

/** A job that went well in less time than this (ms), and waited for nothing, is not told: whoever
 * started it still looks at it, and an edit's builds would fill the bell. */
export const TOLD = { after: 5_000 };

export function start(ctx: Ctx): (() => void) | undefined {
  const { workspace } = ctx;
  if (!workspace.registry.has(Jobs.id)) return undefined;
  /** The running jobs that waited for a person or a time: their starter may be elsewhere. */
  const waited = new Set<string>();
  const brief = (job: JobEvent["job"]) =>
    !waited.has(job.id) && (job.ended ?? Date.now()) - job.created < TOLD.after;
  const notify = async ({ job }: JobEvent) => {
    if (!job.starter || !workspace.registry.has(Workbench.id)) return;
    const { outcome } = job;
    // what its own words say of it may be a refusal: no sign of success
    const told = job.status === "complete" && !!outcome;
    const level = told ? "info" : LEVEL[job.status as keyof typeof LEVEL];
    if (!level) return;
    if (job.status === "complete" && brief(job)) return;
    const key = `notify.${told ? "outcome" : job.status}`;
    const message = await ctx.t(key, ENDED[key] ?? "{title}", {
      title: job.title,
      error: job.error ?? "",
      outcome: outcome ?? "",
    });
    ctx.get(Workbench).notify(level, message, {
      user: job.starter,
      // what went well waits in the bell; what did not is shown
      setting: `${ID}/${job.status === "complete" ? "notify-done" : "notify"}`,
      actions: [
        {
          label: await ctx.t("notify.open", ENDED["notify.open"] ?? "Open"),
          command: OpenJob.id,
          args: { job: job.id },
        },
      ],
    });
  };
  const progress = announceProgress(workspace);
  const off = ctx.get(Jobs).onChange((event) => {
    progress.heard(event);
    workspace.publish(JobsChanged, { job: event.job.id });
    const { job } = event;
    if (job.waitsOn || job.status === "waiting") waited.add(job.id);
    if (!event.ended) return;
    notify(event).catch((e) => console.error(`${ID}: a starter was not told:`, e));
    waited.delete(job.id);
  });
  return () => {
    off();
    progress.stop();
  };
}
