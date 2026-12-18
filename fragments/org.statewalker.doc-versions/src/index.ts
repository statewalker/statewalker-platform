// The versioned documents fragment (statewalker/statewalker-root#863; the projects ADR's decision
// 15, last step): a document taken apart into its parts, each version a commit of them in a hidden
// repository of the fragment's instance; versions listed, compared part by part and reconstructed,
// as commands for people, agents (MCP) and the JSON API.

import { defineFragment, provide, setting, settingsGroup } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { DocumentFormat, ID } from "./api.js";
import { commands } from "./commands.js";
import { FORMATS } from "./formats.js";
import { type Settings, server } from "./server.js";

const defaults: Settings = { auto: true };

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Versioned documents",
  requires: [ProjectFiles],
  settings: defaults,
  server,
  contributes: (f) => [
    ...commands(f),
    // the formats it ships, by MIME type or extension; another fragment adds one the same way
    ...FORMATS.map(({ format, mime, extensions }) =>
      provide(DocumentFormat, {
        level: "resource",
        mime,
        extensions,
        title: format.title,
        create: () => format,
      }),
    ),
    settingsGroup({ id: "doc-versions", title: "Versioned documents", order: 55 }),
    setting<Settings>({
      key: "auto",
      group: "doc-versions",
      title: "A version on every change",
      description: "A document with versions gets a new one whenever its file changes",
      type: "boolean",
    }),
  ],
});
