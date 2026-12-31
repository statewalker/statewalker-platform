// The harness's calls back to the runtime (src/host.ts): each is answered by the turn of its own
// session, also while another turn of the same member runs.
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import type { AgentTurnHost } from "../src/api.js";
import { answers, registry, sessionKey } from "../src/host.js";

const turn = (name: string): AgentTurnHost => ({
  tools: async () => [
    {
      name: "keep",
      description: name,
      parameters: {},
      parallel: false,
      run: async () => ({ output: name }),
    },
  ],
  commands: async () => [{ name: "keep", run: async () => ({ stdout: name }) }],
  gate: async () => ({ decision: "deny", reason: name }),
  beforeTools: async () => {
    throw new Error(name);
  },
  instructions: async () => name,
});

test("two turns of a member at once: each session's calls reach its own turn (statewalker/statewalker-root#1242)", async () => {
  const ws = "rt:alice";
  registry().turns.set(sessionKey(ws, "a"), turn("a"));
  registry().turns.set(sessionKey(ws, "b"), turn("b"));
  // the latest turn's
  registry().grants.set(ws, {
    user: "alice",
    role: "editor",
    admin: false,
    files: new MemFilesApi(),
    turn: turn("b"),
  });
  // "c" goes on from an approval: no turn of its own is known
  for (const [session, own] of [
    ["a", "a"],
    ["b", "b"],
    ["c", "b"],
  ]) {
    expect(await answers("tools", [ws, session])).toMatchObject([{ description: own }]);
    expect(await answers("tool", [ws, session, "keep", {}])).toEqual({ output: own });
    expect(await answers("commands", [ws, session])).toEqual(["keep"]);
    expect(await answers("command", [ws, session, "keep", { args: [], cwd: "/" }])).toEqual({
      stdout: own,
    });
    expect(await answers("gate", [ws, session, { tool: "x", kind: "host", args: {} }])).toEqual({
      decision: "deny",
      reason: own,
    });
    await expect(answers("beforeTools", [ws, session])).rejects.toThrow(String(own));
    expect(await answers("instructions", [ws, session])).toBe(own);
  }
});
