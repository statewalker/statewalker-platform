// The git fragment (statewalker/statewalker-root#858; the projects ADR's decision 13): a
// project's history in its own `.git` on webrun-vcs, interoperable with the git CLI, as commands
// for people, agents (MCP) and the JSON API.

import { defineFragment } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { commands } from "./commands.js";
import { remoteCommands } from "./remotes.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Git",
  requires: [L10n, ProjectFiles],
  // Agents see no `.git` unless the owner grants it with a rule for agents (the access ADR as
  // amended by #858): a default only narrows, under the owner's rules.
  rules: [{ path: "resource://**/.git", mode: "hidden", agent: true }],
  contributes: () => [...commands(), ...remoteCommands()],
});
