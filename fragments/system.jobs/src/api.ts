// The jobs fragment's public contract (statewalker/statewalker-root#880; ADR jobs-as-workflows,
// decision 5), in the fragment declaration API (ADR fragment-declaration-api): the app runtime's
// jobs (fragments' Workflows started through `ctx.jobs`, whose index the runtime keeps behind its
// `Jobs` adapter) for people, agents and MCP, and the Jobs views of a member. Every command acts
// as its caller: they list and read the jobs they started (an admin all of them), and cancel
// those; an agent sees its user's jobs and cancels only its own. A job the caller does not see is
// answered `not-found`, as one that does not exist.

import { JOB_WAITS } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";

export type {
  JobDetail,
  JobInfo,
  JobLogLine,
  JobProgress,
  JobStatus,
} from "@statewalker/core.sdk";

export const ID = "system.jobs";
const { change, command, key } = declare(ID);

/** The longest job id the commands take, in characters. */
export const MAX_JOB = 200;

const Job = s.string({
  minLength: 1,
  maxLength: MAX_JOB,
  description: "The job's id, as the command that started it gave it",
});
const Status = s.enum(["queued", "running", "waiting", "complete", "errored", "cancelled"]);
const info = {
  id: s.string(),
  fragment: s.string(),
  workflow: s.string(),
  title: s.string(),
  starter: s.string(),
  agent: s.optional(s.string()),
  status: Status,
  cancelling: s.optional(s.boolean()),
  progress: s.optional(s.object({ done: s.number(), total: s.optional(s.number()) })),
  resources: s.optional(s.array(s.string())),
  waitsOn: s.optional(s.enum(JOB_WAITS)),
  error: s.optional(s.string()),
  created: s.number(),
  updated: s.number(),
  ended: s.optional(s.number()),
};
const Info = s.object(info);
const Detail = s.object({
  ...info,
  log: s.array(s.object({ stamp: s.number(), at: s.number(), text: s.string() })),
  stamp: s.number(),
  output: s.optional(s.unknown()),
});
const Shown = s.object({ surfaceId: s.string({ description: "The view's id" }) });

/** The jobs the caller sees, newest first. */
export const ListJobs = command("list", {
  title: "Jobs",
  description: "Lists the background jobs, running and finished, the newest first.",
  categories: ["Activity"],
  tags: ["jobs.read"],
  keywords: ["tasks", "background", "progress", "running"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ jobs: s.array(Info) }),
});

/** A job the caller sees: where it stands, its progress, its log after stamp `since` (all of it
 * without), and its result once complete. */
export const GetJob = command("get", {
  title: "Job",
  description: "Tells where a background job stands: its progress, its log and its result.",
  categories: ["Activity"],
  tags: ["jobs.read"],
  keywords: ["task", "background", "progress", "status", "log"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    job: Job,
    since: s.optional(
      s.integer({ minimum: 0, description: "The last log stamp read: only the lines after it" }),
    ),
  },
  output: Detail,
});

/** Cancels a job the caller may cancel: a waiting job ends at once, a running one when its step
 * returns (`cancelling` until then). */
export const CancelJob = command("cancel", {
  title: "Cancel job",
  description: "Cancels a background job.",
  categories: ["Activity"],
  tags: ["jobs.run"],
  keywords: ["task", "stop", "abort", "background"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { job: Job },
  output: Info,
});

/** Opens the caller's Jobs list. */
export const ShowJobs = command("show", {
  title: "Jobs",
  categories: ["Activity"],
  tags: ["jobs", "activity"],
  access: "read",
  input: {},
  output: Shown,
});

/** Opens a job's view for the caller: its progress, log, result and Cancel. */
export const OpenJob = command("open", {
  title: "Job",
  categories: ["Activity"],
  tags: ["jobs"],
  access: "read",
  input: { job: Job },
  output: Shown,
});

/** A job changed (started, moved on, cancelled, ended): the open Jobs views reload, and their
 * panels read them again as their member. */
export const JobsChanged = change<{ job: string }>("jobs-changed");

/** A member's Jobs list (`params.user`: the runtime's view hub serves it to that member alone). */
export const JOBS_TYPE = key("jobs");
export const JOBS_VIEW_PREFIX = "jobs-";
/** Users and job ids are encoded without loss (as the workbench's `dialogsView`): two members
 * never share a view. */
const enc = (s: string) => encodeURIComponent(s);
export const jobsView = (user: string) => `${JOBS_VIEW_PREFIX}${enc(user)}`;

/** A member's view of one job. */
export const JOB_TYPE = key("job");
export const JOB_VIEW_PREFIX = "job-";
/** ":" separates the member from the job: `encodeURIComponent` escapes it in both. */
export const jobView = (user: string, job: string) => `${JOB_VIEW_PREFIX}${enc(user)}:${enc(job)}`;
/** Whether view `id` is a member's view of job `job`. */
export const isJobView = (id: string, job: string) =>
  id.startsWith(JOB_VIEW_PREFIX) && id.endsWith(`:${enc(job)}`);

/** The client half's components (client/client.tsx). */
export const JOBS_PANEL = "JobsList";
export const JOB_PANEL = "JobView";
