// The help fragment: the Help window over the pages every fragment contributes (`HelpSource` of
// system.workbench), searched by its server part (src/server.ts, the `./server` entry, paired by the
// host). It also gives the pages about the workbench itself.

import {
  type Ctx,
  command,
  defineFragment,
  fail,
  provide,
  Settings,
  Views,
} from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { ANY_EDITOR, HelpSource } from "@statewalker/system.workbench/api";
import { helpIndex } from "./adapter.js";
import { HELP_PANEL, HELP_TYPE, helpView, ID, ShowHelp, ShowViewHelp } from "./api.js";
import { gather } from "./gather.js";
import { workbenchHelp } from "./pages.js";
import { views } from "./views.js";

/** Opens the caller's Help window with `shown`: a page (`topic`, null: the contents) or a search
 * (`query`); without it, as it is. */
async function open(ctx: Ctx, shown?: { topic?: string | null; query: string }) {
  const user = ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";
  const all = ctx.get(Views);
  const surfaceId = await all.open({
    id: helpView(user),
    type: HELP_TYPE,
    params: user ? { user } : {},
  });
  if (shown) await all.update(surfaceId, shown);
  return { surfaceId, ...(shown?.topic ? { topic: shown.topic } : {}) };
}

export default defineFragment({
  id: ID,
  title: "Help",
  requires: [L10n, Settings, Views],
  client: { source: "../client/client.tsx", components: [HELP_PANEL] },
  contributes: [
    helpIndex(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => workbenchHelp }) }),
    command(
      ShowHelp,
      async (ctx, { topic, query }) => {
        if (query !== undefined) return open(ctx, { query });
        if (topic && !(await gather(ctx.workspace)).topics.some((o) => o.id === topic))
          return fail(ShowHelp, "no-topic", { topic });
        return open(ctx, { topic: topic ?? null, query: "" });
      },
      { menu: { menu: "help", group: "help", icon: "circle-help" } },
    ),
    command(
      ShowViewHelp,
      async (ctx, { view }) => {
        const type = view ? (await ctx.get(Views).get(view))?.type : undefined;
        // the Help window itself is in front: it stays on its page
        if (type === HELP_TYPE) return open(ctx);
        const { topics } = await gather(ctx.workspace);
        const about = (name?: string) => topics.find((o) => name && o.views.includes(name));
        const editor = type && view?.startsWith("editor:") ? ANY_EDITOR : undefined;
        return open(ctx, { topic: (about(type) ?? about(editor))?.id ?? null, query: "" });
      },
      { menu: { menu: "help", group: "help", order: 1, key: "F1", page: "view" } },
    ),
  ],
});
