// SPIKE (statewalker/statewalker-root#1065, for the ADR of #1040): CamelRun as an application
// fragment. It declares CamelRun (`application`) and manages it: the host runs it beside the app
// runtime, and the workbench's people and agents ask its agents through the fragment's commands.

import {
  type ApplicationStatus,
  adapter,
  command,
  defineFragment,
  forward,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import {
  AskCamelRun,
  CAMELRUN_PANEL,
  CamelRun,
  CamelRunChanged,
  CamelRunStatus,
  CamelRunView,
  ID,
  ShowCamelRun,
  StartCamelRun,
  StopCamelRun,
} from "./api.js";
import { camelrun } from "./application.js";

/** The agent the view talks to. */
const AGENT = "workbench";

const brief = (status: ApplicationStatus | null) => {
  if (!status) throw new Error("This host runs no external applications");
  if (status.state === "failed") throw new Error(`CamelRun failed: ${status.error}`);
  return { state: status.state, origin: status.origin };
};

export default defineFragment({
  id: ID,
  title: "CamelRun",
  application: camelrun,
  requires: [Views],
  client: { source: "../client/client.tsx", components: [CAMELRUN_PANEL] },
  contributes: [
    adapter(CamelRun, forward("status", "start", "stop", "ask", "history")),
    command(ShowCamelRun, async (ctx) => ({ surfaceId: await ctx.get(Views).open(CamelRunView) }), {
      menu: { menu: "view", group: "5", icon: "bot" },
    }),
    command(CamelRunStatus, async (ctx) => {
      const status = await ctx.get(CamelRun).status();
      return { state: status?.state ?? "unavailable", origin: status?.origin ?? "" };
    }),
    command(StartCamelRun, async (ctx) => brief(await ctx.get(CamelRun).start())),
    command(StopCamelRun, async (ctx) => brief(await ctx.get(CamelRun).stop())),
    command(AskCamelRun, async (ctx, { agent, prompt }) => ({
      answer: await ctx.get(CamelRun).ask(agent, prompt),
    })),
    viewType({
      type: CamelRunView.type,
      title: "CamelRun",
      icon: "bot",
      on: [CamelRunChanged],
      data: ["status", "turns"],
      async load(object, ctx) {
        object.data.status = await ctx.get(CamelRun).status();
        object.data.turns = await ctx.get(CamelRun).history(AGENT);
      },
      components: () => [{ id: "root", component: CAMELRUN_PANEL }],
      actions: {
        async start({ ctx }) {
          await ctx.runtime.run(StartCamelRun, {});
        },
        async stop({ ctx }) {
          await ctx.runtime.run(StopCamelRun, {});
        },
        async ask({ ctx, input }) {
          await ctx.runtime.run(AskCamelRun, { agent: AGENT, prompt: String(input.prompt) });
        },
      },
    }),
  ],
});
