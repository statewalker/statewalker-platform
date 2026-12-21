// An agent's token runs only the commands exposed to agents (statewalker/statewalker-platform
// #363): at the runtime's entry and in process (`withCaller`: a tool that runs another command),
// a command whose `expose` does not name "agent" is refused (403) to a token narrowed for an agent,
// whatever its user may run. Its user runs it as before.

import { asAgent } from "@statewalker/core.app-runtime/access";
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const Tool = commandToken("org.example.tools/tool", {
  title: "Tool",
  access: "read",
  expose: ["agent", "mcp"],
  input: s.json<{ id?: string }>({ type: "object" }),
});
const Hidden = commandToken("org.example.tools/hidden", {
  title: "Hidden",
  access: "read",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<string>({}),
});
const McpOnly = commandToken("org.example.tools/mcp-only", {
  title: "Mcp only",
  access: "read",
  expose: ["mcp"],
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<string>({}),
});
const tools = defineFragment({
  id: "org.example.tools",
  contributes: [
    // a tool; with `id`, it runs that command for its own caller
    command(Tool, async (scope, { id }) =>
      id ? scope.runtime.run({ id } as never, {} as never) : "tool",
    ),
    command(Hidden, async () => "hidden"),
    command(McpOnly, async () => "mcp"),
  ],
});
const app: Application = { id: "org.example.app.tools", version: "1.0.0", fragments: [tools.id] };
const RT = "alice/tools";

async function setUp() {
  const h = localHost(newCatalog([app], [tools]));
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const run = async (token: string, id: string, args: object = {}) => {
    const res = await h.fetch(
      new Request("http://local/runtimes/alice/tools/api/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args: [id, args] }),
      }),
    );
    const body = (await res.json()) as {
      value?: unknown;
      error?: { code: string; message: string; data?: unknown };
    };
    return { status: res.status, value: body.value, error: body.error?.message };
  };
  return { alice, agent: asAgent(alice, "assistant"), run };
}

test("at the entry: an agent runs what is exposed to agents, and nothing else", async () => {
  const { alice, agent, run } = await setUp();
  expect(await run(agent, Tool.id)).toMatchObject({ status: 200, value: "tool" });
  expect((await run(agent, Hidden.id)).status).toBe(403);
  expect((await run(agent, McpOnly.id)).status).toBe(403);
  // its user runs them all
  expect(await run(alice, Hidden.id)).toMatchObject({ status: 200, value: "hidden" });
  expect(await run(alice, McpOnly.id)).toMatchObject({ status: 200, value: "mcp" });
});

test("in process: a tool running another command for its agent is refused that command", async () => {
  const { alice, agent, run } = await setUp();
  expect((await run(agent, Tool.id, { id: Hidden.id })).status).toBe(403);
  expect(await run(agent, Tool.id, { id: Tool.id })).toMatchObject({ status: 200, value: "tool" });
  expect(await run(alice, Tool.id, { id: Hidden.id })).toMatchObject({
    status: 200,
    value: "hidden",
  });
});
