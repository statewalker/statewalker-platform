// The previewer (statewalker/statewalker-root#859; the projects ADR's decisions 11 and 14): a
// project's build output served on a session origin of its own, reusing PeerShare's session
// shell, in a member's preview view that reloads when a build writes the output.

import { AuthError } from "@statewalker/core.app-runtime/access";
import { type CommandScope, command, defineFragment, menu, Views } from "@statewalker/core.kernel";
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
      async (scope, { project }) => {
        // a page's view: an agent acting for its user has no page, and gets no session origin
        if (scope.caller && scope.runtime.principal({ caller: scope.caller }).agent)
          throw new AuthError(403, "The preview is not for agents");
        return { surfaceId: await showPreview(scope, whose(scope), project) };
      },
      "Preview",
    ),
    menu(ShowPreview, { menu: "view", title: "Preview", group: "5", icon: "play" }),
    ...views(),
  ],
});
