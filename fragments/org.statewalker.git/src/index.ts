// The git fragment (statewalker/statewalker-root#858; the projects ADR's decision 13): a
// project's history in its own `.git` on webrun-vcs, interoperable with the git CLI, as commands
// for people, agents (MCP) and the JSON API. In the fragment declaration API (ADR
// fragment-declaration-api, amended 2026-12-21): its contributions are data (an array), its
// settings inline; it never imports its server part (src/server.ts, the `./server` entry), which
// holds webrun-vcs: the host pairs the two halves.

import { defineFragment, provide, setting, settingsGroup, Views } from "@statewalker/core.sdk";
import { Nature, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { CHECKPOINTS, GIT_PANEL, ID } from "./api.js";
import { bundleCommands } from "./bundles.js";
import { checkpointCommands } from "./checkpoints.js";
import { commands } from "./commands.js";
import { fileStatus } from "./file-status.js";
import { keptMoves } from "./kept-at.js";
import { remoteCommands } from "./remotes.js";
import { answerLent, gitWork } from "./repositories.js";
import { gitServer } from "./serving.js";
import { closingVersions, versionFolders } from "./version-folders.js";
import { fileBaselines, fileVersions } from "./versions.js";
import { views } from "./views.js";

const defaults = {
  checkpoints: true,
  "files-changes": true,
  "files-colors": true,
  "files-branch": true,
};

export default defineFragment({
  id: ID,
  title: "Git",
  requires: [L10n, ProjectFiles, Views],
  // Agents see no `.git` unless the owner grants it with a rule for agents (the access ADR as
  // amended by #858): a default only narrows, under the owner's rules.
  // The same for the checkpoints, whose access is decided at `<project>/.statewalker-checkpoints`.
  rules: [
    { path: "resource://**/.git", mode: "hidden", agent: true },
    { path: `resource://**/${CHECKPOINTS}`, mode: "hidden", agent: true },
  ],
  settings: defaults,
  // its server part does git's work on the files this half lends it
  answer: answerLent,
  // its client half: the history view's panel (client/client.tsx); the view's tab, its title and
  // icon, comes with the view type
  client: { source: "../client/client.tsx", components: [GIT_PANEL] },
  contributes: [
    gitWork(),
    // a repository served to a peer, for whatever carries git's requests there
    gitServer(),
    ...commands(),
    ...views(),
    ...remoteCommands(),
    // its history as one file, and back
    ...bundleCommands(),
    ...checkpointCommands(),
    // what the explorer shows of a repository and its files, and offers to do with them (#1075)
    ...fileStatus(),
    // the history of a folder of the person's computer, kept here, follows it
    keptMoves,
    // a version of a repository as a folder beside it (statewalker-platform#831)
    ...versionFolders(),
    // the versions of a file it can be compared with
    fileVersions(),
    // and what an editor marks the changed lines against
    fileBaselines(),
    // a nature (#857): a project whose folder holds `.git` is a git repository; a manifest naming
    // it in a runtime without this fragment has the fragment proposed to the owner
    provide(Nature, {
      level: "workspace",
      create: () => ({
        id: ID,
        title: "Git repository",
        fragments: [ID],
        detect: (project) => project.has(".git"),
      }),
    }),
    settingsGroup({ id: "git", title: "Git", icon: "git-branch", order: 50 }),
    setting({
      key: "checkpoints",
      group: "git",
      title: "Checkpoints",
      description: "A checkpoint of every project before an agent runs",
      type: "boolean",
    }),
    // what the files panels show of git (file-status.ts); all of it stays in a file's information
    setting({
      key: "files-changes",
      group: "git",
      title: "Changes in the files panels",
      description: "The letter of a changed, new or conflicting file, and how many a folder has",
      type: "boolean",
    }),
    setting({
      key: "files-colors",
      group: "git",
      title: "Colors of the files' names",
      description: "Changed, new, conflicting and ignored files have a color each",
      type: "boolean",
    }),
    setting({
      key: "files-branch",
      group: "git",
      title: "Branch in the files panels",
      description: "The branch of a repository's folder, and how it stands to the remote",
      type: "boolean",
    }),
  ],
  // the versions open as folders that nobody reads are closed
  start: closingVersions,
});
