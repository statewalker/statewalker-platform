// The tally fragment (the assistant application, statewalker/statewalker-root#847), in the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): a
// count its server part keeps, reached only through its `Tally` adapter; a view with +1 and
// Reset, its tab's title and icon its view type's (so no client half), reloaded by the change
// the server part announces; and commands for them. Its contributions are data (an array). It
// never imports the server part (src/server.ts, the `./server` entry): the host pairs the two
// halves.

import { adapter, command, defineFragment, forward, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, column, row, text } from "@statewalker/core.sdk/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CountTally,
  ID,
  Increment,
  ResetTally,
  ShowTally,
  Tally,
  TallyChanged,
  TallyView,
} from "./api.js";

export default defineFragment({
  id: ID,
  title: "Tally",
  requires: [L10n, Views],
  contributes: [
    // the gateway: forwards these methods to the server part, as each call's caller
    adapter(Tally, forward("count", "add", "reset")),

    // handlers: each answers the count as `{ count }`
    command(Increment, async (ctx) => ({ count: await ctx.get(Tally).add(1) })),
    command(ResetTally, async (ctx) => ({ count: await ctx.get(Tally).reset() })),
    command(CountTally, async (ctx) => ({ count: await ctx.get(Tally).count() })),
    command(ShowTally, async (ctx) => ({ surfaceId: await ctx.get(Views).open(TallyView) }), {
      menu: { menu: "view", group: "notes", order: 3, icon: "check" },
    }),

    viewType({
      type: TallyView.type,
      title: "Tally",
      icon: "check",
      place: { zone: "aside", width: 320 },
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
