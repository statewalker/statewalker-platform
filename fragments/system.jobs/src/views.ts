// The Jobs views (statewalker/statewalker-root#880): a member's Jobs list and a member's view of
// one job, each with `params.user` (the runtime's view hub serves it to that member alone). Their
// data is filled as that member through the commands (they see their own jobs, an admin all), by
// the commands that open them and by every action, which run with the member's connection as
// caller; `load` runs as the runtime and sets only the labels. When a job changes, the open views
// are marked `stale` (start.ts) and their panel reads them again as its member; a job's view reads
// only the log lines after the last stamp it has.

import {
  type CommandScope,
  type JobDetail,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CancelJob,
  GetJob,
  ID,
  JOB_PANEL,
  JOB_TYPE,
  JOBS_PANEL,
  JOBS_TYPE,
  ListJobs,
  OpenJob,
} from "./api.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(workspace: Workspace): Promise<Record<string, string>> {
  const t = await workspace.require(L10n).translator(ID);
  return Object.fromEntries(Object.entries(TEXTS).map(([k, english]) => [k, t(k, english)]));
}

/** The Jobs list's data, read as the scope's caller. */
export async function listOf(scope: CommandScope): Promise<Record<string, unknown>> {
  const { jobs } = await scope.runtime.run(ListJobs, {});
  return { jobs, error: "" };
}

/** A job's view data after `before` (what it shows now): the log lines after its stamp joined
 * to those it has, read as the scope's caller. */
export async function jobOf(
  scope: CommandScope,
  job: string,
  before?: JobDetail,
): Promise<Record<string, unknown>> {
  const since = before?.id === job ? before.stamp : 0;
  const read = await scope.runtime.run(GetJob, { job, since });
  const log = since ? [...(before?.log ?? []), ...read.log] : read.log;
  return { job: { ...read, log }, title: read.title, error: "" };
}

export const views = () => {
  /** Runs an action's command as the member, then reads the view again as them; a refusal shows
   * as `error`. */
  const acting =
    (
      fn: (
        scope: CommandScope,
        input: Record<string, unknown>,
        object: ActionContext["object"],
      ) => Promise<unknown>,
      read: (object: ActionContext["object"], scope: CommandScope) => Promise<object>,
    ) =>
    async ({ object, input, scope }: ActionContext) => {
      let error = "";
      try {
        await fn(scope, (input ?? {}) as Record<string, unknown>, object);
      } catch (e) {
        error = failure(e);
      }
      try {
        Object.assign(object.data, await read(object, scope));
      } catch (e) {
        error ||= failure(e);
      }
      if (error) object.data.error = error;
    };
  const readList = (_o: ActionContext["object"], scope: CommandScope) => listOf(scope);
  const readJob = (o: ActionContext["object"], scope: CommandScope) =>
    jobOf(scope, String(o.params?.job ?? ""), o.data.job as JobDetail | undefined);
  const cancel = (scope: CommandScope, job: unknown) =>
    scope.runtime.run(CancelJob, { job: String(job) });
  return [
    viewType({
      type: JOBS_TYPE,
      data: ["title", "labels", "jobs", "error", "stale"],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        object.data.labels = labels;
        object.data.title = labels["view.title"];
      },
      components: () => [{ id: "root", component: JOBS_PANEL }],
      actions: {
        refresh: acting(async () => {}, readList),
        cancel: acting((scope, { job }) => cancel(scope, job), readList),
        open: acting(
          (scope, { job }) => scope.runtime.run(OpenJob, { job: String(job) }),
          readList,
        ),
      },
    }),
    viewType({
      type: JOB_TYPE,
      data: ["title", "labels", "job", "error", "stale"],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        object.data.labels = labels;
        // the job's title once read as the member (its tab's), the list's until then
        object.data.title =
          (object.data.job as JobDetail | undefined)?.title ?? labels["view.title"];
      },
      components: () => [{ id: "root", component: JOB_PANEL }],
      actions: {
        refresh: acting(async () => {}, readJob),
        cancel: acting((scope, _input, object) => cancel(scope, object.params?.job), readJob),
      },
    }),
  ];
};
