// The CamelRun spike's test application (statewalker/statewalker-root#1065): the fragment and what it
// requires, its layout opening the CamelRun view.

import { type AnyFragment, type Application, withServer } from "@statewalker/core.sdk";
import camelrunRuntime from "@statewalker/fragment.camelrun";
import { ShowCamelRun } from "@statewalker/fragment.camelrun/api";
import { server } from "@statewalker/fragment.camelrun/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const camelrun = withServer(camelrunRuntime, server);

export const camelrunTestApp: Application = {
  id: "org.statewalker.camelrun.tests",
  version: "1.0.0",
  title: "CamelRun (tests)",
  fragments: [l10n.id, workbench.id, camelrun.id],
  layout: [{ command: ShowCamelRun.id }],
};

export const fragments: AnyFragment[] = [l10n, workbench, camelrun];
