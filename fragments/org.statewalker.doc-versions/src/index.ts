// The versioned documents fragment (statewalker/statewalker-root#863; the projects ADR's decision
// 15, last step): a document taken apart into its parts, each version a commit of them in a hidden
// repository of the fragment's instance; versions listed, compared part by part and reconstructed,
// as commands for people, agents (MCP) and the JSON API. Its contributions are data (an array); it
// never imports its server part (src/server.ts, the package's `./server` entry): the host pairs
// the two halves.

import { defineFragment, provide, setting, settingsGroup, Views } from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DocumentFormat, ID, VERSIONS_PANEL } from "./api.js";
import { versionSource } from "./beside.js";
import { commands } from "./commands.js";
import { SETTINGS, type Settings } from "./documents.js";
import { fileActions, fileFields, fileStatus } from "./file-info.js";
import { FORMATS } from "./formats.js";
import { versionsHelp } from "./help.js";
import { versionMoves } from "./moves.js";
import { views } from "./views.js";

/** The choices of `keep`. */
const KEEP = ["10", "50", "100", "500", "all"];

export default defineFragment({
  id: ID,
  title: "Versioned documents",
  requires: [L10n, ProjectFiles, Views],
  settings: SETTINGS,
  // its client half: the versions view's panel (client/client.tsx); the view's tab, its title and
  // icon, comes with the view type
  client: { source: "../client/client.tsx", components: [VERSIONS_PANEL] },
  contributes: [
    ...commands(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => versionsHelp }) }),
    // what the explorer shows of a document with versions, and offers on one (#1075)
    fileFields(),
    fileStatus(),
    fileActions(),
    // the versions go with a document that is renamed or moved
    versionMoves,
    // its versions, for a comparison side by side
    versionSource(),
    // the formats it ships, by MIME type or extension; another fragment adds one the same way
    ...FORMATS.map(({ format, mime, extensions }) =>
      provide(DocumentFormat, {
        level: "resource",
        mime,
        extensions,
        create: () => format,
      }),
    ),
    settingsGroup({ id: "doc-versions", title: "Versioned documents", icon: "history", order: 55 }),
    setting<Settings>({
      key: "auto",
      group: "doc-versions",
      title: "A version on every change",
      description: "A document with versions gets a new one whenever its file changes",
      type: "boolean",
    }),
    setting<Settings>({
      key: "keep",
      group: "doc-versions",
      title: "Versions kept",
      description: "How many versions of a document are kept; older ones are dropped",
      type: "choice",
      choices: KEEP.map((value) => ({ value, label: value === "all" ? "All" : value })),
    }),
  ],
});
