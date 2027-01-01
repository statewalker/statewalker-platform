// The previewer (statewalker/statewalker-root#859; the projects ADR's decisions 11 and 14): a
// project's build output served on a session origin of its own, reusing PeerShare's session
// shell, in a member's preview view that reloads when a build writes the output. In the fragment
// declaration API (ADR fragment-declaration-api): one declaration for its command, its title and
// its menu item; its view type gives its tab's title and icon, and its client half keeps only the
// view's panel.

import {
  type ArgsOf,
  type CommandScope,
  command,
  defineFragment,
  fail,
  provide,
  Views,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Pages } from "@statewalker/fragment.build/api";
import { BuiltPage, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { CallPreview, CallStop } from "@statewalker/system.workbench/api";
import { ID, PREVIEW_PANEL, ReadPage, ShowPage, ShowPreview, UsePage } from "./api.js";
import { endSteps, readPage, usePage } from "./reading.js";
import { STEP_TEXTS, stepLine } from "./steps.js";
import { showPage, showPreview, views } from "./views.js";

/** The caller's user; none for the runtime's own work. */
const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

export default defineFragment({
  id: ID,
  title: "Preview",
  requires: [L10n, ProjectFiles, Views],
  // its client half: the preview view's panel (client/client.tsx)
  client: { source: "../client/client.tsx", components: [PREVIEW_PANEL] },
  contributes: [
    command(
      ShowPreview,
      async (ctx, { project }) => {
        // a page's view: an agent acting for its user has no page, and gets no session origin
        if (ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).agent)
          throw new AuthError(403, "The preview is not for agents");
        return { surfaceId: await showPreview(ctx, whose(ctx), project) };
      },
      {
        menu: [
          { menu: "view", group: "development", order: 1, icon: "play" },
          { menu: "run", title: "Run Project", group: "start", key: "Ctrl+F5", icon: "play" },
        ],
      },
    ),
    command(ShowPage, async (ctx, { uri }) => {
      if (ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).agent)
        throw new AuthError(403, "The preview is not for agents");
      const surfaceId = await showPage(ctx, whose(ctx), uri);
      return surfaceId ? { surfaceId } : fail(ShowPage, "no-page", { uri });
    }),
    // for agents, which have no page: their user's tells
    command(ReadPage, (ctx, given) => readPage(ctx, whose(ctx), given)),
    command(UsePage, (ctx, given) => usePage(ctx, whose(ctx), given)),
    provide(CallStop, {
      level: "workspace",
      create: (workspace) => ({
        command: UsePage.id,
        stop: (args, { user }) => endSteps(workspace, user, (args as ArgsOf<typeof UsePage>).steps),
      }),
    }),
    // the person who is asked reads the steps in words
    provide(CallPreview, {
      level: "workspace",
      create: (workspace) => ({
        command: UsePage.id,
        changes: async (args) => {
          const { project, steps } = args as ArgsOf<typeof UsePage>;
          const t = await workspace.require(L10n).translator(ID);
          return [
            ...(project ? [t("step.on", STEP_TEXTS["step.on"], { project })] : []),
            ...steps.map((step, i) => {
              const line = stepLine(step, (key, values) => t(key, STEP_TEXTS[key], values));
              return `${i + 1}. ${line}`;
            }),
          ].join("\n");
        },
      }),
    }),
    // an editor shows the page beside the text it is made of
    provide(BuiltPage, {
      level: "workspace",
      create: (workspace) => ({
        callOf: async (uri) =>
          workspace.registry.has(Pages.id) && (await workspace.require(Pages).of(uri))
            ? { command: ShowPage.id, args: { uri } }
            : undefined,
      }),
    }),
    ...views(),
  ],
});
