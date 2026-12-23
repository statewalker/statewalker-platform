// The work under way on files (statewalker/statewalker-root#1074): a job names the files and
// folders it works on (`JobInfo.resources`), and the jobs fragment is a source of `FileProgress`
// for them. Whoever may read a file learns that something works on it and how far it is; the
// job's title, and the way to it, are for those who see the job.

import {
  type JobEvent,
  type JobInfo,
  Jobs,
  jobEnded,
  provide,
  type Workspace,
} from "@statewalker/core.sdk";
import { FileInfoChanged, FileProgress, type Progress } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, OpenJob } from "./api.js";
import { FILES } from "./texts.js";

/** The least time between two announcements of progress (ms). */
export const PACE = 250;

/** Whether a job is at work on its files: not ended, nor waiting for a person's answer. */
const working = (job: JobInfo) => !jobEnded(job.status) && !job.waitsOn;

export const fileProgress = () =>
  provide(FileProgress, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, by) {
        if (!workspace.registry.has(Jobs.id)) return {};
        const jobs = workspace.require(Jobs);
        const all = (await jobs.list()).filter((job) => job.resources?.length && working(job));
        if (!all.length) return {};
        const asked = new Set(uris);
        const seen = by.caller ? new Set((await jobs.list(by)).map((job) => job.id)) : undefined;
        const t = await workspace.require(L10n).translator(ID);
        const [title, unnamed] = [
          t("files.open", FILES["files.open"] ?? ""),
          t("files.working", FILES["files.working"] ?? ""),
        ];
        const out: Record<string, Progress> = {};
        // the newest first: the one that started last on a file is the one shown
        for (const job of all) {
          const sees = !seen || seen.has(job.id);
          for (const uri of job.resources ?? [])
            if (asked.has(uri))
              out[uri] ??= {
                label: sees ? job.title : unnamed,
                ...job.progress,
                ...(sees ? { run: { title, command: OpenJob.id, args: { job: job.id } } } : {}),
              };
        }
        return out;
      },
    }),
  });

/** Tells what shows files that a job at work on some of them moved on, at most once per `PACE`. */
export function announceProgress(workspace: Workspace): {
  heard(event: JobEvent): void;
  stop(): void;
} {
  const uris = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  const tell = () => {
    timer = undefined;
    last = Date.now();
    workspace.publish(FileInfoChanged, { uris: [...uris] });
    uris.clear();
  };
  return {
    heard({ job }) {
      if (!job.resources?.length) return;
      for (const uri of job.resources) uris.add(uri);
      timer ??= setTimeout(tell, Math.max(0, last + PACE - Date.now()));
    },
    stop: () => clearTimeout(timer),
  };
}
