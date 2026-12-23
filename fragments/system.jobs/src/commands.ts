// The jobs commands (statewalker/statewalker-root#880), one declaration each (its handler, its
// title and its menu item): for people, views, agents and MCP alike, each acting as its caller
// through the runtime's `Jobs` adapter (what they see, what they may cancel), and the commands
// that open a member's Jobs views.

import { type Ctx, command, Jobs, Views } from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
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
const whose = (ctx: Ctx) => (ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : "");

const caller = (ctx: Ctx) => (ctx.caller ? { caller: ctx.caller } : {});

export const commands = () => [
  command(ListJobs, async (ctx) => ({ jobs: await ctx.get(Jobs).list(caller(ctx)) })),
  command(GetJob, async (ctx, { job, since }) =>
    ctx.get(Jobs).get(job, { ...caller(ctx), since: since ?? 0 }),
  ),
  command(CancelJob, async (ctx, { job }) => ctx.get(Jobs).cancel(job, caller(ctx))),
  command(
    ShowJobs,
    async (ctx) => {
      const user = whose(ctx);
      const views = ctx.get(Views);
      const id = jobsView(user);
      await views.open({ id, type: JOBS_TYPE, params: user ? { user } : {} });
      await views.update(id, await listOf(ctx));
      return { surfaceId: id };
    },
    { menu: { menu: "view", group: "5", icon: "list" } },
  ),
  command(OpenJob, async (ctx, { job }) => {
    const user = whose(ctx);
    // read first: a job the caller does not see opens nothing (a 404)
    const data = await jobOf(ctx, job);
    const views = ctx.get(Views);
    const id = jobView(user, job);
    await views.open({ id, type: JOB_TYPE, params: { ...(user ? { user } : {}), job } });
    await views.update(id, data);
    ctx.get(Workbench).focus(id); // open before: its tab comes to the front
    return { surfaceId: id };
  }),
];
