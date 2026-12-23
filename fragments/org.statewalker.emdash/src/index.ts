// SPIKE (statewalker/statewalker-root#1062, for the ADR of #1040): EmDash as an application fragment.
// It declares EmDash (`application`) and manages it: the host runs it beside the app runtime.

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
  EMDASH_PANEL,
  EmDash,
  EmDashChanged,
  EmDashStatus,
  EmDashView,
  ID,
  SetEmDashSecret,
  ShowEmDash,
  StartEmDash,
  StopEmDash,
} from "./api.js";
import { emdash } from "./application.js";

const brief = (status: ApplicationStatus | null) => {
  if (!status) throw new Error("This host runs no external applications");
  if (status.state === "failed") throw new Error(`EmDash failed: ${status.error}`);
  return { state: status.state, origin: status.origin };
};

export default defineFragment({
  id: ID,
  title: "EmDash",
  application: emdash,
  requires: [Views],
  client: { source: "../client/client.tsx", components: [EMDASH_PANEL] },
  contributes: [
    adapter(EmDash, forward("status", "start", "stop", "secret")),
    command(ShowEmDash, async (ctx) => ({ surfaceId: await ctx.get(Views).open(EmDashView) }), {
      menu: { menu: "view", group: "5", icon: "newspaper" },
    }),
    command(EmDashStatus, async (ctx) => {
      const status = await ctx.get(EmDash).status();
      return { state: status?.state ?? "unavailable", origin: status?.origin ?? "" };
    }),
    command(StartEmDash, async (ctx) => brief(await ctx.get(EmDash).start())),
    command(StopEmDash, async (ctx) => brief(await ctx.get(EmDash).stop())),
    command(SetEmDashSecret, async (ctx, { name, value }) => {
      const status = await ctx.get(EmDash).secret(name, value);
      return { state: status?.state ?? "unavailable", origin: status?.origin ?? "" };
    }),
    viewType({
      type: EmDashView.type,
      title: "EmDash",
      icon: "newspaper",
      on: [EmDashChanged],
      data: ["status"],
      async load(object, ctx) {
        object.data.status = await ctx.get(EmDash).status();
      },
      components: () => [{ id: "root", component: EMDASH_PANEL }],
      actions: {
        async refresh({ object, ctx }) {
          object.data.status = await ctx.get(EmDash).status();
        },
        async start({ ctx }) {
          await ctx.runtime.run(StartEmDash, {});
        },
        async stop({ ctx }) {
          await ctx.runtime.run(StopEmDash, {});
        },
      },
    }),
  ],
});
