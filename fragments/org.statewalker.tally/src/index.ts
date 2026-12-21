// The tally fragment (the assistant application, statewalker/statewalker-root#847), in the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): a
// count its server part keeps, reached only through its `Tally` adapter; a view with +1 and
// Reset, its tab's title and icon its view type's (so no client half), reloaded by the change
// the server part announces; and commands for them.

import { adapter, command, defineFragment, Views, viewType } from "@statewalker/core.kernel";
import { act, bind, column, row, text } from "@statewalker/core.kernel/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CountTally,
  ID,
  Increment,
  ResetTally,
  ShowTally,
  TALLY_TYPE,
  TALLY_VIEW,
  Tally,
  type TallyApi,
  TallyChanged,
} from "./api.js";
import { server } from "./server.js";

export default defineFragment<typeof server>({
  id: ID,
  version: "1.0.0",
  title: "Tally",
  requires: [L10n, Views],
  server,
  contributes: () => [
    adapter<TallyApi, typeof server>(Tally, ({ server }) => ({
      count: () => server.count(),
      add: (n) => server.add(n),
      reset: () => server.reset(),
    })),

    command(Increment, async (ctx) => ({ count: await ctx.get(Tally).add(1) })),
    command(ResetTally, async (ctx) => ({ count: await ctx.get(Tally).reset() })),
    command(CountTally, async (ctx) => ({ count: await ctx.get(Tally).count() })),
    command(
      ShowTally,
      async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: TALLY_VIEW, type: TALLY_TYPE }),
      }),
      { menu: { menu: "view", group: "5", icon: "check" } },
    ),

    viewType({
      type: TALLY_TYPE,
      title: "Tally",
      icon: "check",
      on: [TallyChanged],
      data: ["count", "shown", "labels"],
      async load(object, ctx) {
        const count = await ctx.get(Tally).count();
        object.data.count = count;
        object.data.shown = String(count);
        object.data.labels = {
          increment: await ctx.t("view.increment", "+1"),
          reset: await ctx.t("view.reset", "Reset"),
        };
      },
      components: () => [
        column("root", ["title", "count", "buttons"]),
        text("title", bind("/title"), "h4"),
        text("count", bind("/shown"), "h2"),
        row("buttons", ["increment", "reset"]),
        ...act("increment", bind("/labels/increment"), "increment", {}, "primary"),
        ...act("reset", bind("/labels/reset"), "reset"),
      ],
      actions: {
        async increment({ ctx }) {
          await ctx.runtime.run(Increment, {});
        },
        async reset({ ctx }) {
          await ctx.runtime.run(ResetTally, {});
        },
      },
    }),
  ],
});
