// What the jobs fragment's runtime half hears once the app runtime assembled its workspace
// (statewalker/statewalker-root#880): every job change marks the open Jobs views stale (each panel
// reads its view again as its member: nobody is sent what they may not see), and a job that ends
// notifies its starter alone (the workbench's per-member notifications), with a button that opens
// the job's view.

import { type CommandScope, type JobEvent, Jobs, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, JOB_VIEW_PREFIX, JOBS_VIEW_PREFIX, jobView, OpenJob } from "./api.js";
import { ENDED } from "./texts.js";

const LEVEL = { complete: "success", errored: "error", cancelled: "warning" } as const;

export function start({ workspace }: CommandScope): (() => void) | undefined {
  if (!workspace.registry.has(Jobs.id)) return undefined;
  let stamp = 0;
  const stale = async ({ job }: JobEvent) => {
    const views = workspace.require(Views);
    const suffix = jobView("", job.id).slice(JOB_VIEW_PREFIX.length);
    stamp = Math.max(stamp + 1, Date.now());
    for (const id of await views.list())
      if (
        id.startsWith(JOBS_VIEW_PREFIX) ||
        (id.startsWith(JOB_VIEW_PREFIX) && id.endsWith(suffix))
      )
        await views.update(id, { stale: stamp }).catch(() => {});
  };
  const notify = async ({ job }: JobEvent) => {
    if (!job.starter || !workspace.registry.has(Workbench.id)) return;
    const level = LEVEL[job.status as keyof typeof LEVEL];
    if (!level) return;
    const t = await workspace.require(L10n).translator(ID);
    const key = `notify.${job.status}`;
    const message = t(key, ENDED[key] ?? "{title}", {
      title: job.title,
      error: job.error ?? "",
    });
    workspace.require(Workbench).notify(level, message, {
      user: job.starter,
      actions: [
        {
          label: t("notify.open", ENDED["notify.open"] ?? "Open"),
          command: OpenJob.id,
          args: { job: job.id },
        },
      ],
    });
  };
  return workspace.require(Jobs).onChange((event) => {
    stale(event).catch((e) => console.error(`${ID}: a view was not marked:`, e));
    if (event.ended) notify(event).catch((e) => console.error(`${ID}: a starter was not told:`, e));
  });
}
