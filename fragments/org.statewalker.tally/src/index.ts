// The tally fragment (the assistant application, statewalker/statewalker-root#847): a count its
// server half keeps, a view with +1 and Reset, and commands for them. On the old line its server
// half sent its own surface; on the platform every view is the runtime's, drawn from its data.

import {
  command,
  defineFragment,
  menu,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { act, bind, column, row, text } from "@statewalker/core.kernel/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import { CountTally, ID, Increment, ResetTally, ShowTally, TALLY_TYPE, TALLY_VIEW } from "./api.js";
import { type Link, server } from "./server.js";

const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

async function refresh(workspace: Workspace) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(TALLY_VIEW)) void views.reload(TALLY_VIEW).catch(() => {});
}

const commands = (f: Link) => [
  command(
    Increment,
    async (scope) => {
      const count = await f.server.add(1);
      await refresh(scope.workspace);
      return { count };
    },
    "+1",
  ),
  command(
    ResetTally,
    async (scope) => {
      const count = await f.server.reset();
      await refresh(scope.workspace);
      return { count };
    },
    "Reset Tally",
  ),
  command(CountTally, async () => ({ count: await f.server.count() }), "Tally"),
  command(
    ShowTally,
    async (scope) => ({
      surfaceId: await scope.workspace.require(Views).open({ id: TALLY_VIEW, type: TALLY_TYPE }),
    }),
    "Tally",
  ),
];

const views = (f: Link) => [
  viewType({
    type: TALLY_TYPE,
    data: ["title", "count", "shown", "labels"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const count = await f.server.count();
      object.data.title = t("view.title", "Tally");
      object.data.count = count;
      object.data.shown = String(count);
      object.data.labels = {
        increment: t("view.increment", "+1"),
        reset: t("view.reset", "Reset"),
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
      async increment({ scope }) {
        await scope.runtime.run(Increment, {});
      },
      async reset({ scope }) {
        await scope.runtime.run(ResetTally, {});
      },
    },
  }),
];

export default defineFragment({
  id: ID,
  version: "1.0.0",
  // its view's tab in the platform's page (src/client.ts, statewalker-platform#342)
  client: { source: "client.ts", components: [] },
  title: "Tally",
  requires: [L10n, Views],
  server,
  contributes: (f) => [
    ...views(f),
    ...commands(f),
    menu(ShowTally, { menu: "view", title: "Tally", group: "5", icon: "check" }),
  ],
});
