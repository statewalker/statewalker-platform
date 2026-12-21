// The jobs fragment's public contract (statewalker/statewalker-root#880; ADR jobs-as-workflows,
// decision 5), in the fragment declaration API (ADR fragment-declaration-api): the app runtime's
// jobs (fragments' Workflows started through `ctx.jobs`, whose index the runtime keeps behind its
// `Jobs` adapter) for people, agents and MCP, and the Jobs views of a member. Every command acts
// as its caller: they list and read the jobs they started (an admin all of them), and cancel
// those; an agent sees its user's jobs and cancels only its own. A job the caller does not see is
// answered `not-found`, as one that does not exist.

import { changeToken, commandToken, JOB_WAITS } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export type {
  JobDetail,
  JobInfo,
  JobLogLine,
  JobProgress,
  JobStatus,
} from "@statewalker/core.kernel";

export const ID = "system.jobs";

/** The longest job id the commands take, in characters. */
export const MAX_JOB = 200;

const Job = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(MAX_JOB),
  v.description("The job's id, as the command that started it gave it"),
);
const Status = v.picklist(["queued", "running", "waiting", "complete", "errored", "cancelled"]);
const Info = v.object({
  id: v.string(),
  fragment: v.string(),
  workflow: v.string(),
  title: v.string(),
  starter: v.string(),
  agent: v.optional(v.string()),
  status: Status,
  cancelling: v.optional(v.boolean()),
  progress: v.optional(v.object({ done: v.number(), total: v.optional(v.number()) })),
  waitsOn: v.optional(v.picklist(JOB_WAITS)),
  error: v.optional(v.string()),
  created: v.number(),
  updated: v.number(),
  ended: v.optional(v.number()),
});
const Detail = v.object({
  ...Info.entries,
  log: v.array(v.object({ stamp: v.number(), at: v.number(), text: v.string() })),
  stamp: v.number(),
  output: v.optional(v.unknown()),
});
const Shown = v.object({ surfaceId: v.pipe(v.string(), v.description("The view's id")) });

/** The jobs the caller sees, newest first. */
export const ListJobs = commandToken(`${ID}/list`, {
  title: "Jobs",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(v.object({ jobs: v.array(Info) })),
});

/** A job the caller sees: where it stands, its progress, its log after stamp `since` (all of it
 * without), and its result once complete. */
export const GetJob = commandToken(`${ID}/get`, {
  title: "Job",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      job: Job,
      since: v.optional(
        v.pipe(
          v.number(),
          v.integer(),
          v.minValue(0),
          v.description("The last log stamp read: only the lines after it"),
        ),
      ),
    }),
  ),
  output: json(Detail),
});

/** Cancels a job the caller may cancel: a waiting job ends at once, a running one when its step
 * returns (`cancelling` until then). */
export const CancelJob = commandToken(`${ID}/cancel`, {
  title: "Cancel job",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ job: Job })),
  output: json(Info),
});

/** Opens the caller's Jobs list. */
export const ShowJobs = commandToken(`${ID}/show`, {
  title: "Jobs",
  access: "read",
  input: json(v.strictObject({})),
  output: json(Shown),
});

/** Opens a job's view for the caller: its progress, log, result and Cancel. */
export const OpenJob = commandToken(`${ID}/open`, {
  title: "Job",
  access: "read",
  input: json(v.strictObject({ job: Job })),
  output: json(Shown),
});

/** A job changed (started, moved on, cancelled, ended): the open Jobs views reload, and their
 * panels read them again as their member. */
export const JobsChanged = changeToken<{ job: string }>(`${ID}/jobs-changed`);

/** A member's Jobs list (`params.user`: the runtime's view hub serves it to that member alone). */
export const JOBS_TYPE = `${ID}/jobs`;
export const JOBS_VIEW_PREFIX = "jobs-";
/** Users and job ids are encoded without loss (as the workbench's `dialogsView`): two members
 * never share a view. */
const enc = (s: string) => encodeURIComponent(s);
export const jobsView = (user: string) => `${JOBS_VIEW_PREFIX}${enc(user)}`;

/** A member's view of one job. */
export const JOB_TYPE = `${ID}/job`;
export const JOB_VIEW_PREFIX = "job-";
/** ":" separates the member from the job: `encodeURIComponent` escapes it in both. */
export const jobView = (user: string, job: string) => `${JOB_VIEW_PREFIX}${enc(user)}:${enc(job)}`;
/** Whether view `id` is a member's view of job `job`. */
export const isJobView = (id: string, job: string) =>
  id.startsWith(JOB_VIEW_PREFIX) && id.endsWith(`:${enc(job)}`);

/** The client half's components (client/client.tsx). */
export const JOBS_PANEL = "JobsList";
export const JOB_PANEL = "JobView";
