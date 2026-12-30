// What the agents test application's hosts run: the application and its fragments.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import assistantRuntime from "@statewalker/fragment.assistant";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import mcpServersRuntime from "@statewalker/fragment.mcp-servers";
import { mcpServersServer } from "@statewalker/fragment.mcp-servers/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import agentsPackage from "../../package.json" with { type: "json" };
import agentsRuntime from "../../src/index.ts";
import { server as agentsServer } from "../../src/server.ts";
import { agentsApp, outsideApp, toolsApp } from "./application.ts";
import probe from "./probe/index.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
// the assistant's runtime half and its server part, built apart: paired
const assistant = withServer(assistantRuntime, assistantServer);
// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });
// the outside servers of the tests are at this machine
const mcpServers = withServer(
  mcpServersRuntime,
  mcpServersServer({ internalHosts: ["127.0.0.1"] }),
);

export const catalog = newCatalog(
  [agentsApp, toolsApp, outsideApp],
  [l10n, workbench, files, agents, assistant, mcpServers, probe],
);
