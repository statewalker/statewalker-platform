// The agents test application (statewalker/statewalker-root#940): the assistant over system.agents,
// with the files fragment (a project, "notes", to read AGENTS.md and hidden files from) and the
// workbench (settings, the vault's page).
import type { Application } from "@statewalker/core.kernel";
import { ID as ASSISTANT } from "@statewalker/fragment.assistant/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";
import { ID as AGENTS } from "../../src/api.ts";

export const agentsApp: Application = {
  id: "org.statewalker.test.agents",
  version: "0.0.0",
  title: "Agents",
  fragments: [L10N, WORKBENCH, FILES, AGENTS, ASSISTANT],
};
