// The build fragment (statewalker/statewalker-root#859; the projects ADR's decision 11): the
// build system builder fragments contribute to. Builds run on webrun-builder, incrementally and
// resumably, triggered by the project change stream; each builder's state is in its own
// instance; output goes to the manifest's output folder; problems show in the Problems view,
// progress through notifications and status.

import { defineFragment, Views } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, PROBLEMS_PANEL } from "./api.js";
import { commands, menus } from "./commands.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Build",
  requires: [L10n, ProjectFiles, Views],
  // its client half: the Problems view's panel (client/client.tsx)
  client: { source: "../client/client.tsx", components: [PROBLEMS_PANEL] },
  contributes: () => [...commands(), ...menus(), ...views()],
});
