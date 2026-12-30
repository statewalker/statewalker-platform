// A scope for a caller made of a scope for another (an agent's narrowed token, statewalker/
// statewalker-platform#388): who it says the caller is, and whose its changes of mounts are, is the
// inner one's, never the outer's, which may reach more.

import { expect, test } from "vitest";
import { type CommandScope, withCaller } from "../src/index.js";

test("a scope in a scope acts for its own caller, in every runtime method", async () => {
  const asked: [string, unknown][] = [];
  const say =
    (name: string, at: number) =>
    (...args: unknown[]) =>
      asked.push([name, (args[at] as { caller?: string } | undefined)?.caller]);
  const runtime = {
    principal: say("principal", 0),
    addMount: say("addMount", 1),
    updateMount: say("updateMount", 2),
    removeMount: say("removeMount", 1),
    proposeInstall: say("proposeInstall", 1),
  };
  const outer = withCaller({ runtime } as never as CommandScope, "member");
  const inner = withCaller(outer, "narrowed");
  for (const { runtime: r } of [outer, inner]) {
    r.principal();
    r.principal({ caller: undefined });
    r.addMount({ name: "x" });
    r.updateMount("x", {});
    r.removeMount("x");
    r.proposeInstall(["x"], { reason: "y" });
  }
  expect(asked.slice(0, 6).map(([, who]) => who)).toEqual(Array(6).fill("member"));
  expect(asked.slice(6).map(([, who]) => who)).toEqual(Array(6).fill("narrowed"));
});
