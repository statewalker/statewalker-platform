// The jobs commands (statewalker/statewalker-root#880): for people, views, agents and MCP alike,
// each acting as its caller through the runtime's `Jobs` adapter (what they see, what they may
// cancel), and the commands that open a member's Jobs views.

import { type CommandScope, command, Jobs, menu, Views } from "@statewalker/core.kernel";
import {
  CancelJob,
  GetJob,
  JOB_TYPE,
  JOBS_TYPE,
  jobsView,
  jobView,
  ListJobs,
  OpenJob,
  ShowJobs,
} from "./api.js";
import { jobOf, listOf } from "./views.js";

/** The caller's user ("" for the runtime's own work). */
const whose = (scope: CommandScope) =>
  scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : "";

const caller = (scope: CommandScope) => (scope.caller ? { caller: scope.caller } : {});

export const commands = () => [
  command(
    ListJobs,
    async (scope) => ({ jobs: await scope.workspace.require(Jobs).list(caller(scope)) }),
    "Jobs",
  ),
  command(
    GetJob,
    async (scope, { job, since }) =>
      scope.workspace
        .require(Jobs)
        .get(String(job), { ...caller(scope), since: Number(since ?? 0) || 0 }),
    "Job",
  ),
  command(
    CancelJob,
    async (scope, { job }) => scope.workspace.require(Jobs).cancel(String(job), caller(scope)),
    "Cancel job",
  ),
  command(
    ShowJobs,
    async (scope) => {
      const user = whose(scope);
      const views = scope.workspace.require(Views);
      const id = jobsView(user);
      await views.open({ id, type: JOBS_TYPE, params: user ? { user } : {} });
      await views.update(id, await listOf(scope));
      return { surfaceId: id };
    },
    "Jobs",
  ),
  command(
    OpenJob,
    async (scope, { job }) => {
      const user = whose(scope);
      // read first: a job the caller does not see opens nothing (a 404)
      const data = await jobOf(scope, String(job));
      const views = scope.workspace.require(Views);
      const id = jobView(user, String(job));
      await views.open({
        id,
        type: JOB_TYPE,
        params: { ...(user ? { user } : {}), job: String(job) },
      });
      await views.update(id, data);
      return { surfaceId: id };
    },
    "Job",
  ),
];

export const menus = () => [
  menu(ShowJobs, { menu: "view", title: "Jobs", group: "5", icon: "list" }),
];
