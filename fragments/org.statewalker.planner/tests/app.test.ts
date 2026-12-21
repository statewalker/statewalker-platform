// The planner on its own test application (statewalker-platform#338): the fragment, the assistant
// whose plugin point it joins, and what the assistant requires (system.l10n, system.workbench,
// system.agents). A probe fragment of this test lists the plugins the assistant gives every
// session's agent (its AgentPlugin point): the planner's joins while it is installed, and leaves
// with it. Its instructions reaching the model: fragments/system.agents/tests/tools.test.ts.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment, withServer } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import assistantRuntime from "@statewalker/fragment.assistant";
import { AgentPlugin, type AgentPluginApi } from "@statewalker/fragment.assistant/api";
import assistantPackage from "@statewalker/fragment.assistant/package.json" with { type: "json" };
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";

// the fragment from its package, its version its package.json's; the assistant's halves paired
const planner = await fragmentPackage(new URL("..", import.meta.url));
const assistant = withServer(assistantRuntime, assistantServer, {
  version: assistantPackage.version,
});

// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

const Plugins = commandToken("org.example.plugins/list", {
  title: "List",
  access: "read",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<{ plugins: AgentPluginApi[] }>({ type: "object" }),
});
const probe = defineFragment({
  id: "org.example.plugins",
  contributes: [
    command(Plugins, async (scope) => {
      const ws = scope.workspace;
      const found = ws.registry.match(ws, AgentPlugin.id);
      return { plugins: found.map((p) => p.create(ws) as AgentPluginApi) };
    }),
  ],
});

const plannerApp = () =>
  testApplication([l10n, workbench, agents, assistant, planner, probe as never]);
const joined = async (app: Awaited<ReturnType<typeof plannerApp>>) =>
  JSON.stringify((await app.run(Plugins)).plugins);

test("the planner's instructions, skill and agent join a session, and leave with the fragment", async () => {
  const app = await plannerApp();
  const plugins = await joined(app);
  expect(plugins).toContain("day-plan");
  expect(plugins).toContain("organizer");
  await app.call("remove", ID);
  expect(await joined(app)).not.toContain("day-plan");
  await app.call("install", ID);
  expect(await joined(app)).toContain("day-plan");
  app.sleep();
});

test("the planner has no command of its own: nothing for agents or people to run", async () => {
  const app = await plannerApp();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_planner__"))).toEqual([]);
  app.sleep();
});
