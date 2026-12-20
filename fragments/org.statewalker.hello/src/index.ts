// The hello fragment (the template's, statewalker/statewalker-root#763): a view, commands for
// people, agents (MCP) and the JSON API, a setting, a server half; its texts in English here,
// other languages in sidecars (`org.statewalker.hello.l10n`, as the notes fragment has).

import { defineFragment, setting, settingsGroup, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { adapters, relayChanges } from "./adapters.js";
import { ID } from "./api.js";
import { commands, menus } from "./commands.js";
import { type Settings, server } from "./server.js";
import { views } from "./views.js";
import { GreetLaterFlow } from "./workflow.js";

const defaults: Settings = { greeting: "Hello" };

export default defineFragment({
  id: ID,
  version: "1.0.0",
  // its view's tab in the platform's page (src/client.ts, statewalker-platform#342)
  client: { source: "client.ts", components: [] },
  title: "Hello",
  settings: defaults,
  requires: [L10n, Views],
  server,
  // its Workflow, a greeting later as a job (statewalker/statewalker-root#879): ctx.workflows
  bindings: { workflows: [{ name: "greet-later", class: GreetLaterFlow }] },
  contributes: (f) => [
    ...adapters(f),
    ...views(),
    ...commands(f),
    ...menus(),
    settingsGroup({ id: `${ID}/hello`, title: "Hello", order: 30 }),
    setting<Settings>({
      key: "greeting",
      group: `${ID}/hello`,
      title: "Greeting",
      description: "The word a greeting starts with",
      type: "string",
    }),
  ],
  // the server half's own changes (a greeting later) reach the views as GreetingsChanged
  start: (scope, f) => relayChanges(scope.workspace, f),
});
