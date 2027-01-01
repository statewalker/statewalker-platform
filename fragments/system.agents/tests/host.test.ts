// The harness's calls back to the runtime (src/host.ts): each is answered by the turn of its own
// session, also while another turn of the same member runs.
import { writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { type AgentTurnHost, DRAFT_MODE } from "../src/api.js";
import {
  answers,
  type MemberGrant,
  registry,
  remoteHost,
  sessionKey,
  tellMode,
} from "../src/host.js";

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

test("a session's files are its own turn's alone; under Review, one that keeps no draft writes nothing (statewalker/statewalker-root#1243)", async () => {
  const ws = "rt2:alice";
  const env = { SYSTEM_AGENTS_ASK: answers };
  const base = new MemFilesApi();
  const draft = new MemFilesApi();
  const under: AgentTurnHost = { mode: DRAFT_MODE, files: async () => draft };
  const grant: MemberGrant = { user: "alice", role: "editor", admin: false, files: base };
  const of = async (session?: string) => {
    const files = await remoteHost.files?.(ws, env, session);
    if (!files) throw new Error("no files");
    return files;
  };
  const write = async (session?: string) => writeText(await of(session), "/a", "x");
  registry().grants.set(ws, { ...grant, turn: under });
  registry().turns.set(sessionKey(ws, "review"), under);
  registry().turns.set(sessionKey(ws, "ask"), { mode: "default" });
  await write("review");
  expect([await draft.exists("/a"), await base.exists("/a")]).toEqual([true, false]);
  // one whose turn is not known here: not the latest turn's draft, nor the files
  await expect(write("other")).rejects.toThrow("EAGAIN");
  // the mode is the member's: a turn that began under another policy writes nothing unasked
  await expect(write("ask")).rejects.toThrow("EACCES");
  await expect(write()).rejects.toThrow("EACCES");
  expect(await (await of("ask")).exists("/a")).toBe(false);
  expect(await base.exists("/a")).toBe(false);
  // what it reads goes through its turn's own files all the same
  const own = new MemFilesApi();
  await writeText(own, "/mine", "x");
  registry().turns.set(sessionKey(ws, "ask"), { mode: "default", files: async () => own });
  expect(await (await of("ask")).exists("/mine")).toBe(true);
  await expect(write("ask")).rejects.toThrow("EACCES");
  registry().turns.set(sessionKey(ws, "ask"), { mode: "default" });
  await tellMode(ws, DRAFT_MODE, async () => {});
  registry().grants.set(ws, { ...grant, turn: { mode: "default" } });
  // the harness has the mode of before until it took the new one
  await expect(write("ask")).rejects.toThrow("EACCES");
  await expect(tellMode(ws, "default", () => Promise.reject(new Error("lost")))).rejects.toThrow();
  await expect(write("ask")).rejects.toThrow("EACCES");
  await tellMode(ws, "default", async () => {});
  await write("ask");
  expect(await base.exists("/a")).toBe(true);
});
