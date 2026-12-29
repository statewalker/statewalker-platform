// The fragment the Vitest preset is tested with (tests/vitest-preset.test.ts): a count, shown.

import { adapter, command, defineFragment, forward, Views, viewType } from "@statewalker/core.sdk";
import { bind, text } from "@statewalker/core.sdk/a2ui";
import { Add, Changed, Count, Counter, ID, Show, Uses, View } from "./api.js";

export default defineFragment({
  id: ID,
  title: "Preset",
  requires: [Views],
  contributes: [
    adapter(Counter, forward("add", "count", "uses")),
    command(Add, async (ctx) => ({ count: await ctx.get(Counter).add() })),
    command(Count, async (ctx) => ({ count: await ctx.get(Counter).count() })),
    command(Uses, async (ctx) => ({ uses: await ctx.get(Counter).uses() })),
    command(Show, async (ctx) => ({ surfaceId: await ctx.get(Views).open(View) })),
    viewType({
      type: View.type,
      title: "Count",
      on: [Changed],
      data: ["count"],
      async load(object, ctx) {
        object.data.count = await ctx.get(Counter).count();
      },
      components: () => [text("root", bind("/count"))],
    }),
  ],
});
