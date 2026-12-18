// The jobs fragment's public contract (statewalker/statewalker-root#880; ADR jobs-as-workflows,
// decision 5): the app runtime's jobs (fragments' Workflows started through `ctx.jobs`, whose index
// the runtime keeps behind its `Jobs` adapter) for people, agents and MCP, and the Jobs views of a
// member. Every command acts as its caller: they list and read the jobs they started (an admin
// all of them), and cancel those; an agent sees its user's jobs and cancels only its own.

import {
  commandToken,
  type JobDetail,
  type JobInfo,
  type JsonSchema,
} from "@statewalker/core.kernel";

export type {
  JobDetail,
  JobInfo,
  JobLogLine,
  JobProgress,
  JobStatus,
} from "@statewalker/core.kernel";

export const ID = "system.jobs";

const job: JsonSchema = {
  type: "string",
  description: "The job's id, as the command that started it gave it",
};

/** The jobs the caller sees, newest first. */
export const ListJobs = commandToken<Record<string, never>, { jobs: JobInfo[] }>(`${ID}/list`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: { type: "object", properties: {}, additionalProperties: false },
});

/** A job the caller sees: where it stands, its progress, its log after stamp `since` (all of it
 * without), and its result once complete. */
export const GetJob = commandToken<{ job: string; since?: number }, JobDetail>(`${ID}/get`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: {
      job,
      since: { type: "number", description: "The last log stamp read: only the lines after it" },
    },
    required: ["job"],
    additionalProperties: false,
  },
});

/** Cancels a job the caller may cancel: a waiting job ends at once, a running one when its step
 * returns (`cancelling` until then). */
export const CancelJob = commandToken<{ job: string }, JobInfo>(`${ID}/cancel`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: { job },
    required: ["job"],
    additionalProperties: false,
  },
});

type Shown = { surfaceId: string };

/** Opens the caller's Jobs list. */
export const ShowJobs = commandToken<Record<string, never>, Shown>(`${ID}/show`, {
  access: "read",
});

/** Opens a job's view for the caller: its progress, log, result and Cancel. */
export const OpenJob = commandToken<{ job: string }, Shown>(`${ID}/open`, {
  access: "read",
  input: {
    type: "object",
    properties: { job },
    required: ["job"],
    additionalProperties: false,
  },
});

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
