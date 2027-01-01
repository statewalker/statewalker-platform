// The developer fragment (statewalker/statewalker-root#1171): the assistant works on projects as a
// developer does. It joins what others offer (org.statewalker.build and its builders, the tests, the
// preview, the help, the chat) and has no state and no server part of its own.

import { command, defineFragment, fail, provide, Views } from "@statewalker/core.sdk";
import { AgentPlugin, Questions } from "@statewalker/fragment.assistant/api";
import { Build } from "@statewalker/fragment.build/api";
import { NewSession } from "@statewalker/fragment.chat/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { Check, Fix, ID, Make, ShowStart, START_PANEL } from "./api.js";
import { check, knownOf } from "./check.js";
import { startHelp } from "./help.js";
import { plugin } from "./instructions.js";
import { projectOf } from "./projects.js";
import { draftOf, suggest } from "./questions.js";
import { make, showStart, startPage } from "./start.js";

export default defineFragment({
  id: ID,
  title: "Developer",
  requires: [L10n, Views, Build, NewSession],
  client: { source: "../client/client.tsx", components: [START_PANEL] },
  contributes: [
    command(Check, async (ctx, { project: name, uri }) => {
      const project = await projectOf(ctx, name);
      if (!project) return fail(Check, "not-found", { project: name ?? "" });
      return check(ctx, project, uri);
    }),
    command(
      Fix,
      async (ctx, { project: name }) => {
        const project = await projectOf(ctx, name);
        if (!project) return fail(Fix, "not-found", { project: name ?? "" });
        const draft = await draftOf(ctx, project, (await knownOf(ctx, project)).errors);
        const { surfaceId } = await ctx.runtime.run(NewSession, { draft });
        return { surfaceId };
      },
      { menu: { menu: "run", group: "debug", order: 20, icon: "bot" } },
    ),
    command(Make, make),
    command(ShowStart, showStart, {
      menu: { menu: "file", group: "new", order: 2, icon: "message-square" },
    }),
    startPage,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => startHelp }) }),
    provide(AgentPlugin, { level: "workspace", create: plugin }),
    provide(Questions, { level: "workspace", create: () => ({ suggest }) }),
  ],
});
