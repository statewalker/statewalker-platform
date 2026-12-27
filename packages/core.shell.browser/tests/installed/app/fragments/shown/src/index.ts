// A fragment for tests/installed-views.test.ts: one view, drawn by a React component of its client
// half; never part of the application's build.
import {
  command,
  commandToken,
  declare,
  defineFragment,
  Views,
  viewType,
} from "@statewalker/core.sdk";

const ID = "org.example.shown";
const Shown = declare(ID).viewObject("panel");

export default defineFragment({
  id: ID,
  title: "Shown",
  client: { source: "../client/client.tsx", components: ["ShownPanel"] },
  requires: [Views],
  contributes: [
    command(
      commandToken(`${ID}/show`, {
        title: "Show",
        access: "read",
        input: { type: "object" },
        output: { type: "object" },
      }),
      async (ctx) => ({ surfaceId: await ctx.get(Views).open(Shown) }),
    ),
    viewType({
      type: Shown.type,
      title: "Shown",
      data: ["greeting"],
      async load(object) {
        object.data.greeting = "from the runtime half";
      },
      components: () => [{ id: "root", component: "ShownPanel" }],
    }),
  ],
});
