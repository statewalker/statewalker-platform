// What an outside agent (an MCP client) changes is taken back in one step
// (statewalker/statewalker-platform#909): its writing calls are a series until it rests; its person
// is told then which files it changed, and Undo puts those back alone. Over the wire, as a client
// calls; the minute of rest is cut short.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import { toolName, withServer } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import assistantRuntime from "@statewalker/fragment.assistant";
import { UndoSeries } from "@statewalker/fragment.assistant/api";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ID, ListCheckpoints, TakeCheckpoint } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, put } from "./cli.js";

// biome-ignore lint/suspicious/noExplicitAny: replies and views are JSON
type Json = any;

const assistant = withServer(assistantRuntime, assistantServer);
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });
const V = "2026-07-28";
const at = (path: string) => `resource://p/${path}`;

/** The series that wait for their agent's rest: each ends when the test says so. */
let resting: Map<object, () => void>;
beforeEach(() => {
  resting = new Map();
  const [set, clear] = [globalThis.setTimeout, globalThis.clearTimeout];
  vi.stubGlobal("setTimeout", (fn: () => void, ms?: number, ...args: unknown[]) => {
    if (ms !== 60_000) return set(fn, ms, ...args);
    const timer = {};
    resting.set(timer, fn);
    return timer;
  });
  vi.stubGlobal("clearTimeout", (timer: never) => {
    if (!resting.delete(timer)) clear(timer);
  });
});
afterEach(() => vi.unstubAllGlobals());
const rest = () => {
  const ends = [...resting.values()];
  resting.clear();
  for (const end of ends) end();
  return ends.length;
};

async function setUp() {
  const dir = folder();
  for (const name of ["a.txt", "b.txt", "own.txt"]) put(dir, name, `${name}\n`);
  const t = await start([{ name: "p", files: { backend: "node", root: dir } }], [
    agents,
    assistant,
  ] as never);
  await t.ok(t.alice, SetSetting, {
    key: "org.statewalker.assistant/policy-write",
    value: "allow",
    scope: "user",
  });
  const claude = asAgent(t.alice, "claude");
  /** A tool's call as an MCP client makes it. */
  const tool = async (
    token: string,
    command: { id: string },
    args: object,
    client: Json = { name: "claude-code", title: "Claude Code", version: "1" },
  ) => {
    const name = toolName(command.id);
    const res = await t.h.fetch(
      new Request(`http://local/runtimes/${RT}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": V,
          "mcp-method": "tools/call",
          "mcp-name": name,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name,
            arguments: args,
            _meta: {
              "io.modelcontextprotocol/protocolVersion": V,
              "io.modelcontextprotocol/clientCapabilities": {},
              ...(client ? { "io.modelcontextprotocol/clientInfo": client } : {}),
            },
          },
        }),
      }),
    );
    const { result } = (await res.json()) as Json;
    if (!result || result.isError) throw new Error(JSON.stringify(result));
    return result.structuredContent;
  };
  const write = (token: string, path: string, text = "agent\n", client?: Json) =>
    tool(token, WriteFile, { uri: at(path), text }, client);
  const tab = new Subscriber("alice", await t.h.connectWith(t.alice, RT));
  await t.ok(t.alice, ShowWorkbench, {});
  const box = dialogsView("alice");
  const notices = (): Json[] => (tab.model(box) as Json)?.notifications ?? [];
  /** The newest notice, once there are `n`. */
  const told = async (n: number) => {
    await tab.until(() => notices().length >= n);
    return notices().at(-1);
  };
  const answer = async (choice: string) => {
    await tab.until(() => !!(tab.model(box) as Json)?.dialog);
    const { dialog } = tab.model(box) as Json;
    await tab.act(box, "answer", { id: dialog.id, choice, values: {} });
    return dialog;
  };
  const undo = (notice: Json, as = t.alice) =>
    t.ok<{ count: number }>(as, UndoSeries, notice.actions[0].args);
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  return { ...t, dir, claude, tool, write, told, notices, answer, undo, read };
}

test("the calls of an outside agent are one series: told once it rests, undone in one step", async () => {
  const { alice, claude, ok, tool, write, told, undo, read } = await setUp();
  await tool(claude, ReadFile, { uri: at("a.txt") });
  expect(resting.size).toBe(0); // it only read
  await write(claude, "a.txt");
  await write(claude, "new/c.txt");
  // its person works meanwhile
  await ok(alice, WriteFile, { uri: at("own.txt"), text: "mine\n" });
  await write(claude, "b.txt");
  expect(rest()).toBe(1);
  const notice = await told(1);
  expect(notice.message).toBe("Files changed by Claude Code: 3 (p/a.txt, p/b.txt, p/new/c.txt).");
  const { checkpoints } = await ok<Json>(alice, ListCheckpoints, { project: "p" });
  expect(checkpoints.map((c: Json) => c.message)).toEqual([
    "After the changes of Claude Code for alice",
    "Before the changes of Claude Code for alice",
  ]);

  expect(await undo(notice)).toEqual({ count: 3 });
  expect([read("a.txt"), read("b.txt"), read("own.txt")]).toEqual(["a.txt\n", "b.txt\n", "mine\n"]);
  expect(() => read("new/c.txt")).toThrow();
  // and the undo is undone by its own notice
  const back = await told(2);
  expect(back.message).toMatch(/^Files put back as they were: 3/);
  await undo(back);
  expect([read("a.txt"), read("new/c.txt")]).toEqual(["agent\n", "agent\n"]);
});

test("a file changed since is asked about, and a cancelled undo is offered again", async () => {
  const { alice, claude, ok, write, told, answer, undo, read } = await setUp();
  await write(claude, "a.txt");
  await write(claude, "b.txt");
  rest();
  const notice = await told(1);
  await ok(alice, WriteFile, { uri: at("a.txt"), text: "since\n" });
  const first = undo(notice);
  expect((await answer("cancel")).message).toMatch(/\n- p\/a\.txt$/);
  expect(await first).toEqual({ count: 0 });
  expect([read("a.txt"), read("b.txt")]).toEqual(["since\n", "agent\n"]);
  const again = undo(await told(2));
  await answer("leave");
  expect(await again).toEqual({ count: 1 });
  expect([read("a.txt"), read("b.txt")]).toEqual(["since\n", "b.txt\n"]);
});

test("an agent that holds its person's own token can't be told from them: each file is asked about", async () => {
  const { alice, write, told, answer, undo, read } = await setUp();
  await write(alice, "a.txt", "agent\n", null);
  rest();
  const notice = await told(1);
  expect(notice.message).toBe("Files changed by an agent: 1 (p/a.txt).");
  const undone = undo(notice);
  await answer("over");
  expect(await undone).toEqual({ count: 1 });
  expect(read("a.txt")).toBe("a.txt\n");
});

test("two agents at once have a series each, and no agent undoes", async () => {
  const { alice, claude, run, write, told, notices, undo, read } = await setUp();
  const other = asAgent(alice, "codex");
  await write(claude, "a.txt");
  await write(other, "b.txt", "codex\n", { name: "codex\n\u202e".padEnd(200, "x") });
  expect(rest()).toBe(2);
  await told(2);
  const mine = notices().find((n) => n.message.includes("Claude Code"));
  const its = notices().find((n) => n !== mine);
  expect(mine.message).toContain(": 1 (p/a.txt)");
  // what a client calls itself is one short line
  expect(its.message).toMatch(/^Files changed by codex x{54}: 1 \(p\/b\.txt\)\.$/);
  expect((await run(claude, UndoSeries, mine.actions[0].args)).status).toBe(403);
  expect(await undo(mine)).toEqual({ count: 1 });
  expect([read("a.txt"), read("b.txt")]).toEqual(["a.txt\n", "codex\n"]);
});

test("a series without changes, or without checkpoints, tells nothing", async () => {
  const { alice, claude, ok, write, told, notices } = await setUp();
  await write(claude, "a.txt", "a.txt\n");
  rest();
  await ok(alice, TakeCheckpoint, { project: "p" }); // the series' own is taken by then
  await ok(alice, SetSetting, { key: `${ID}/checkpoints`, value: false });
  await write(claude, "b.txt");
  rest();
  await ok(alice, SetSetting, { key: `${ID}/checkpoints`, value: true });
  await write(claude, "own.txt");
  rest();
  expect((await told(1)).message).toContain("p/own.txt");
  expect(notices()).toHaveLength(1);
});

test("its person is told by what they may, when the agent's token is over and its rules are narrower", async () => {
  const { h, alice, claude, write, told, undo, read } = await setUp();
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p", mode: "read", agent: true },
    { path: "resource://p/src", mode: "write", agent: true },
  ]);
  await write(claude, "src/a.ts");
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now + 2 * 60 * 60 * 1000);
  expect(rest()).toBe(1);
  const notice = await told(1);
  clock.mockRestore();
  expect(notice.message).toContain("1 (p/src/a.ts)");
  expect(await undo(notice, alice)).toEqual({ count: 1 });
  expect(() => read("src/a.ts")).toThrow();
});
