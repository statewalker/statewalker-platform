// A tool's call is an agent's act, whatever token its client holds (statewalker/
// statewalker-platform#912): a command tells it from the person's own (`byAgent`), also through the
// commands it runs; and where no policy asks about agents' calls (`AgentGate`), an agent's
// `confirm: false` is no person's yes.

import {
  AgentGate,
  type Application,
  byAgent,
  CommandFailure,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  provide,
} from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const ID = "org.example.acts";
const open = { access: "write", expose: ["agent", "mcp"] } as const;
const Who = commandToken(`${ID}/who`, {
  title: "Who",
  ...open,
  input: s.object({ through: s.optional(s.boolean()) }),
  output: s.json<string>({}),
});
const Remove = commandToken(`${ID}/remove`, {
  title: "Remove All",
  ...open,
  input: s.object({ confirm: s.optional(s.boolean()) }),
  output: s.json<string>({}),
  errors: { "nobody-to-ask": s.object({}, { description: "Pass confirm: false" }) },
});
const acts = defineFragment({
  id: ID,
  contributes: [
    command(Who, async (ctx, { through }) =>
      through ? ctx.runtime.run(Who, {}) : byAgent(ctx) ? "agent" : "person",
    ),
    command(Remove, async (ctx, { confirm = true }) => {
      if (!confirm) return "removed";
      if (ctx.ask)
        return (await ctx.ask({ title: "Sure?", message: "" })).accepted ? "removed" : "kept";
      throw new CommandFailure(Remove.id, { code: "nobody-to-ask", message: "", data: {} });
    }),
  ],
});
const policy = defineFragment({
  id: "org.example.policy",
  contributes: [
    provide(AgentGate, { level: "workspace", create: () => ({ pass: async () => {} }) }),
  ],
});
const RT = "alice/acts";

async function setUp(...fragments: (typeof policy)[]) {
  const all = [acts, ...fragments];
  const app: Application = {
    id: "org.example.app.acts",
    version: "1.0.0",
    fragments: all.map((f) => f.id),
  };
  const h = localHost(newCatalog([app], all));
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const tool = async (c: { id: string }, args: object = {}, token = alice, input?: object) => {
    const name = c.id.replace(/\./g, "_").replace("/", "__");
    return (await h.api("runtime", RT, "tool", name, args, token, input)) as {
      result?: unknown;
      asks?: object;
    };
  };
  const run = (c: { id: string }, args: object = {}, token = alice) =>
    h.api("runtime", RT, "run", c.id, args, token);
  return { alice, tool, run };
}

test("a tool's call is an agent's act, also with its person's own token", async () => {
  const { alice, tool, run } = await setUp();
  expect(await run(Who)).toBe("person");
  expect(await run(Who, { through: true })).toBe("person");
  expect(await run(Who, {}, asAgent(alice, "helper"))).toBe("agent");
  expect((await tool(Who)).result).toBe("agent");
  // and so is what it runs in its turn
  expect((await tool(Who, { through: true })).result).toBe("agent");
});

test("an agent's confirm: false is no person's yes, where no policy asked them", async () => {
  const { alice, tool, run } = await setUp();
  expect(await run(Remove, { confirm: false })).toBe("removed");
  for (const call of [
    tool(Remove, { confirm: false }),
    tool(Remove),
    run(Remove, { confirm: false }, asAgent(alice, "helper")),
  ])
    await expect(call).rejects.toMatchObject({
      code: "nobody-to-ask",
      message: expect.stringMatching(
        /^Remove All asks .*nothing was changed.*Open the application/,
      ),
    });
  // a client that takes questions gets this one
  expect((await tool(Remove, { confirm: false }, alice, {})).asks).toBeTruthy();
});

test("where a policy passes agents' calls, a call it passed is not asked about twice", async () => {
  const { tool } = await setUp(policy);
  expect((await tool(Remove, { confirm: false })).result).toBe("removed");
});
