// A call's questions go to its caller when the caller answers in band (ADR agent-and-ui-protocols,
// decision 9: an MCP client's input requests, statewalker/statewalker-root#921): the run that
// starts a command gives `ask`, its scope carries it, and every command it runs in turn asks the
// same caller.

import { expect, test } from "vitest";
import {
  type CommandScope,
  command,
  contribute,
  defineFragment,
  type Question,
} from "../src/fragment.js";
import { Registry } from "../src/registry.js";
import { s } from "../src/schema.js";
import { commandToken } from "../src/tokens.js";

const Inner = commandToken("org.example.asks/inner", {
  title: "Inner",
  input: s.json<Record<string, never>>({ type: "object" }),
});
const Outer = commandToken("org.example.asks/outer", {
  title: "Outer",
  input: s.json<Record<string, never>>({ type: "object" }),
});

test("a caller's `ask` reaches the command's scope and the commands it runs; without one, none", async () => {
  const registry = new Registry();
  const asks = defineFragment({
    id: "org.example.asks",
    contributes: [
      command(Inner, async (scope) =>
        scope.ask ? scope.ask({ title: "Name", message: "Your name?", fields: ["name"] }) : "none",
      ),
      command(Outer, async (scope) => scope.runtime.run(Inner, {})),
    ],
  });
  const scope = { workspace: { registry }, runtime: {} } as unknown as CommandScope;
  contribute(registry, asks, async () => undefined, scope);
  const asked: Question[] = [];
  const ask = async (q: Question) => {
    asked.push(q);
    return { accepted: true as const, values: { name: "Ada" } };
  };
  const outer = registry.command(Outer.id);
  expect(await outer?.run({}, "token", ask)).toEqual({ accepted: true, values: { name: "Ada" } });
  expect(asked).toEqual([{ title: "Name", message: "Your name?", fields: ["name"] }]);
  expect(await outer?.run({}, "token")).toBe("none");
  expect(await registry.command(Inner.id)?.run({}, undefined, ask)).toMatchObject({
    accepted: true,
  });
});
