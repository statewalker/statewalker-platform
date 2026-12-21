// The previewer (statewalker/statewalker-root#859; the projects ADR's decisions 11 and 14): a
// project's build output served on a session origin of its own, reusing PeerShare's session
// shell, in a member's preview view that reloads when a build writes the output. In the fragment
// declaration API (ADR fragment-declaration-api): one declaration for its command, its title and
// its menu item; its view type gives its tab's title and icon, and its client half keeps only the
// view's panel.

import { AuthError } from "@statewalker/core.app-runtime/access";
import { type CommandScope, command, defineFragment, Views } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, PREVIEW_PANEL, ShowPreview } from "./api.js";
import { showPreview, views } from "./views.js";

/** The caller's user; none for the runtime's own work. */
const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Preview",
  requires: [L10n, ProjectFiles, Views],
  // its client half: the preview view's panel (client/client.tsx)
  client: { source: "../client/client.tsx", components: [PREVIEW_PANEL] },
  contributes: () => [
    command(
      ShowPreview,
      async (ctx, { project }) => {
        // a page's view: an agent acting for its user has no page, and gets no session origin
        if (ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).agent)
          throw new AuthError(403, "The preview is not for agents");
        return { surfaceId: await showPreview(ctx, whose(ctx), project) };
      },
      { menu: { menu: "view", group: "5", icon: "play" } },
    ),
    ...views(),
  ],
});
