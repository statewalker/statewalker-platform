// The template application (statewalker-root#846): the smallest application, a brand and one
// fragment, hello, with the platform's own fragments it needs. The old apps/template on the
// platform.

import type { Application } from "@statewalker/core.kernel";
import { ID as HELLO } from "@statewalker/fragment.hello/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const templateApp: Application = {
  id: "org.statewalker.app.template",
  version: "1.0.0",
  title: "Template",
  fragments: [L10N, WORKBENCH, HELLO],
  branding: { title: "Template", accent: "#0f766e" },
};
