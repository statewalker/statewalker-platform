// The EmDash spike's test application (statewalker/statewalker-root#1062): the fragment and what it
// requires, its layout opening the EmDash view.

import { type AnyFragment, type Application, withServer } from "@statewalker/core.sdk";
import emdashRuntime from "@statewalker/fragment.emdash";
import { ShowEmDash } from "@statewalker/fragment.emdash/api";
import { server } from "@statewalker/fragment.emdash/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const emdash = withServer(emdashRuntime, server);

export const emdashTestApp: Application = {
  id: "org.statewalker.emdash.tests",
  version: "1.0.0",
  title: "EmDash (tests)",
  fragments: [l10n.id, workbench.id, emdash.id],
  layout: [{ command: ShowEmDash.id }],
};

export const fragments: AnyFragment[] = [l10n, workbench, emdash];
