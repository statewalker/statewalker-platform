// The work under way on files (statewalker/statewalker-root#1074): a job names the files and
// folders it works on (`JobInfo.resources`), and the jobs fragment is a source of `FileProgress`
// for them. Whoever may read a file learns that something works on it and how far it is; the
// job's title, and the way to it, are for those who see the job.

import {
  type JobEvent,
  type JobInfo,
  Jobs,
  type JobsApi,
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
/** How long a job tells nothing before its engine is asked whether it still runs, and the least
 * time between two such questions (ms). */
export const SILENT = 30_000;

/** Whether a job is at work on its files: not ended, nor waiting for a person's answer. */
const working = (job: JobInfo) => !jobEnded(job.status) && !job.waitsOn;

/** Asks after the jobs that went silent. One that ended without telling (terminated through its
 * instance, its last report lost) is then ended in the jobs' index too, whose change tells what
 * shows files: an answer never waits for this. */
function asksAfterSilent() {
  const asked = new Map<string, number>();
  return (jobs: JobsApi, atWork: JobInfo[]) => {
    const now = Date.now();
    for (const [id, at] of asked) if (now - at >= SILENT) asked.delete(id);
    for (const { id, updated } of atWork) {
      if (asked.has(id) || now - updated < SILENT) continue;
      asked.set(id, now);
      // (its status alone: no log line is that recent)
      jobs.get(id, { since: Number.MAX_SAFE_INTEGER }).catch(() => {});
    }
  };
}

export const fileProgress = () =>
  provide(FileProgress, {
    level: "workspace",
    create: (workspace) => {
      const askAfter = asksAfterSilent();
      return {
        async read(uris, by) {
          if (!workspace.registry.has(Jobs.id)) return {};
          const jobs = workspace.require(Jobs);
          const all = (await jobs.list()).filter((job) => job.resources?.length && working(job));
          if (!all.length) return {};
          const asked = new Set(uris);
          askAfter(
            jobs,
            all.filter((job) => job.resources?.some((uri) => asked.has(uri))),
          );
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
      };
    },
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
