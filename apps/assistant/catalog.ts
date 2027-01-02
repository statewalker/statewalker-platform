// What the Assistant application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import assistantRuntime from "@statewalker/fragment.assistant";
import assistantTexts from "@statewalker/fragment.assistant/l10n";
import assistantPackage from "@statewalker/fragment.assistant/package.json" with { type: "json" };
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import chatRuntime from "@statewalker/fragment.chat";
import chatTexts from "@statewalker/fragment.chat/l10n";
import chatPackage from "@statewalker/fragment.chat/package.json" with { type: "json" };
import { server as chatServer } from "@statewalker/fragment.chat/server";
import mcpServersRuntime from "@statewalker/fragment.mcp-servers";
import mcpServersTexts from "@statewalker/fragment.mcp-servers/l10n";
import mcpServersPackage from "@statewalker/fragment.mcp-servers/package.json" with {
  type: "json",
};
import { server as mcpServersServer } from "@statewalker/fragment.mcp-servers/server";
import plannerRuntime from "@statewalker/fragment.planner";
import plannerPackage from "@statewalker/fragment.planner/package.json" with { type: "json" };
import tallyRuntime from "@statewalker/fragment.tally";
import tallyPackage from "@statewalker/fragment.tally/package.json" with { type: "json" };
import { server as tallyServer } from "@statewalker/fragment.tally/server";
import todosRuntime from "@statewalker/fragment.todos";
import todosTexts from "@statewalker/fragment.todos/l10n";
import todosPackage from "@statewalker/fragment.todos/package.json" with { type: "json" };
import { server as todosServer } from "@statewalker/fragment.todos/server";
import agentsRuntime from "@statewalker/system.agents";
import agentsTexts from "@statewalker/system.agents/l10n";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import helpRuntime from "@statewalker/system.help";
import helpTexts from "@statewalker/system.help/l10n";
import helpPackage from "@statewalker/system.help/package.json" with { type: "json" };
import { server as helpServer } from "@statewalker/system.help/server";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { assistantApp } from "./application.ts";

// each fragment's halves are built apart: its runtime half, its server part (if any), its version
const assistant = withServer(assistantRuntime, assistantServer, {
  version: assistantPackage.version,
});
const chat = withServer(chatRuntime, chatServer, { version: chatPackage.version });
const planner = withServer(plannerRuntime, undefined, { version: plannerPackage.version });
const tally = withServer(tallyRuntime, tallyServer, { version: tallyPackage.version });
const todos = withServer(todosRuntime, todosServer, { version: todosPackage.version });
// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

// the outside MCP servers' tools, for the agents
const mcpServers = withServer(mcpServersRuntime, mcpServersServer, {
  version: mcpServersPackage.version,
});

export const catalog = newCatalog(
  [assistantApp],
  [
    assistant,
    mcpServers,
    agents,
    chat,
    planner,
    tally,
    todos,
    todosTexts,
    l10n,
    workbench,
    help,
    agentsTexts,
    assistantTexts,
    l10nTexts,
    workbenchTexts,
    helpTexts,
    chatTexts,
    mcpServersTexts,
  ],
);
