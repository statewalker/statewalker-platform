// Checkpoints (statewalker/statewalker-root#858): snapshots of a project in a hidden repository of
// the fragment's instance, taken before an agent runs, and restored; the project's own `.git` is
// never touched; agents see no checkpoints. An agent run's start is played by a probe fragment of
// this test that runs the assistant's run hooks as the assistant does before a run's first tool
// call (on CellB with a model: fragments/system.agents/tests/tools.test.ts).

import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import {
  AgentGate,
  command,
  commandToken,
  defineFragment,
  withCaller,
  withServer,
} from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import assistantRuntime from "@statewalker/fragment.assistant";
import { type AgentRunHook, AgentRunHooks } from "@statewalker/fragment.assistant/api";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import { SetSetting } from "@statewalker/system.workbench/api";
import { describe, expect, test } from "vitest";
import {
  CHECKPOINTS,
  type Checkpoint,
  Commit,
  GetStatus,
  ListCheckpoints,
  RestoreCheckpoint,
  type Status,
  TakeCheckpoint,
} from "../src/api.js";
import { start } from "./app.js";
import { folder, git, put } from "./cli.js";

// the assistant's runtime half and its server part, built apart: paired
const assistant = withServer(assistantRuntime, assistantServer);
// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

/** A project the CLI made a repository of, with one commit and an uncommitted change. */
function project() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  put(dir, "a.txt", "one\n");
  put(dir, "node_modules/x/index.js", "x\n");
  put(dir, ".gitignore", "node_modules/\nbuild/\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  put(dir, "a.txt", "one\nchanged\n");
  put(dir, "build/out.js", "built\n");
  return dir;
}

const onDisk = (dir: string) => ({ name: "p", files: { backend: "node", root: dir } });
const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");

/** The `.git` as the CLI sees it: every ref, the index, the objects. */
const gitState = (dir: string) =>
  [
    git(dir, "show-ref"),
    git(dir, "status", "--porcelain"),
    git(dir, "count-objects", "-v"),
    git(dir, "stash", "list"),
  ].join("\n");

describe("checkpoints by command", () => {
  test("take, list, restore: the files come back, the project's .git is untouched", async () => {
    const dir = project();
    const { alice, ok } = await start([onDisk(dir)]);
    const before = gitState(dir);
    const first = await ok<{ id: string; taken: boolean }>(alice, TakeCheckpoint, {
      project: "p",
      message: "mine",
    });
    expect(first.taken).toBe(true);
    // nothing changed: the same checkpoint
    expect(await ok(alice, TakeCheckpoint, { project: "p" })).toEqual({
      id: first.id,
      taken: false,
    });
    expect(gitState(dir)).toBe(before);
    expect(existsSync(join(dir, CHECKPOINTS))).toBe(false);

    put(dir, "a.txt", "ruined\n");
    put(dir, "new.txt", "made since\n");
    const restored = await ok<{ before: string; paths: string[] }>(alice, RestoreCheckpoint, {
      project: "p",
      id: first.id,
    });
    expect(restored.paths).toEqual(["a.txt", "new.txt"]);
    expect(read(dir, "a.txt")).toBe("one\nchanged\n");
    expect(existsSync(join(dir, "new.txt"))).toBe(false);
    // ignored files are no part of a checkpoint, and stay
    expect(read(dir, "build/out.js")).toBe("built\n");
    expect(read(dir, "node_modules/x/index.js")).toBe("x\n");
    expect(gitState(dir)).toBe(before);

    // the restore is undone by restoring the checkpoint it took first
    await ok(alice, RestoreCheckpoint, { project: "p", id: restored.before });
    expect(read(dir, "a.txt")).toBe("ruined\n");
    expect(read(dir, "new.txt")).toBe("made since\n");
    const { checkpoints } = await ok<{ checkpoints: Checkpoint[] }>(alice, ListCheckpoints, {
      project: "p",
    });
    expect(checkpoints.map((c) => c.message)).toEqual([
      `Restored ${restored.before.slice(0, 12)}`,
      `Restored ${first.id.slice(0, 12)}`,
      `Before restoring ${first.id.slice(0, 12)}`,
      "mine",
    ]);
  });

  test("a project the runtime stores, no repository of its own, has checkpoints too", async () => {
    const { alice, ok } = await start(["p"]);
    await ok(alice, { id: "system.files/write" }, { uri: "resource://p/a.md", text: "v1" });
    const { id } = await ok<{ id: string }>(alice, TakeCheckpoint, { project: "p" });
    await ok(alice, { id: "system.files/write" }, { uri: "resource://p/a.md", text: "v2" });
    await ok(alice, RestoreCheckpoint, { project: "p", id });
    expect(
      await ok<{ text: string }>(alice, { id: "system.files/read" }, { uri: "resource://p/a.md" }),
    ).toMatchObject({ text: "v1" });
  });

  test("what is in the trash is no change of the repository, nor of a checkpoint", async () => {
    const dir = project();
    const { alice, ok } = await start([onDisk(dir)]);
    put(dir, "gone.txt", "untracked\n");
    const { trashed } = await ok<{ trashed: string[] }>(
      alice,
      { id: "system.files/delete" },
      { uris: ["resource://p/a.txt", "resource://p/gone.txt"], confirm: false },
    );
    expect(git(dir, "status", "--porcelain").trim()).toBe("D a.txt");
    const status = await ok<Status>(alice, GetStatus, { project: "p" });
    expect(status.entries.map((c) => c.path)).toEqual(["a.txt"]);

    const { id } = await ok<{ id: string }>(alice, TakeCheckpoint, { project: "p" });
    await ok(alice, { id: "system.files/restore-from-trash" }, { refs: trashed });
    expect(git(dir, "status", "--porcelain")).toBe(" M a.txt\n?? gone.txt\n");
    // the checkpoint was taken without them, and says nothing of the trash
    const restored = await ok<{ paths: string[] }>(alice, RestoreCheckpoint, { project: "p", id });
    expect(restored.paths.sort()).toEqual(["a.txt", "gone.txt"]);
  });

  test("an unknown checkpoint is refused, and nothing changes", async () => {
    const dir = project();
    const { alice, run } = await start([onDisk(dir)]);
    await run(alice, TakeCheckpoint, { project: "p" });
    const id = "0".repeat(40);
    const r = await run(alice, RestoreCheckpoint, { project: "p", id });
    // a declared error: its code, its data and its message (statewalker/statewalker-root#1009)
    expect(r.status).toBe(422);
    expect(r.code).toBe("unknown-checkpoint");
    expect(r.data).toEqual({ id, project: "p" });
    expect(r.error).toBe(`No checkpoint "${id}" of p`);
  });
});

// the start of an agent run: the assistant's run hooks, in order, for the caller
const BeforeRun = commandToken("org.example.run/before", {
  title: "Before",
  access: "read",
  input: s.json<{ text: string }>({ type: "object" }),
  output: s.json<{ ok: true }>({ type: "object" }),
});
const runner = defineFragment({
  id: "org.example.run",
  contributes: [
    command(BeforeRun, async (scope, { text }) => {
      const ws = scope.workspace;
      const user = scope.caller ? scope.runtime.principal().user : undefined;
      for (const p of ws.registry.match(ws, AgentRunHooks.id))
        await (p.create(ws) as AgentRunHook).before({ text, ...(user ? { user } : {}) });
      return { ok: true } as const;
    }),
  ],
});

// a commit as an agent's call: past the policy, `answer` its person's, then run as the agent
interface Asked {
  question: string;
  error?: string;
}
const AsAgent = commandToken("org.example.asking/commit", {
  title: "Commit as an agent",
  input: s.json<{ args: object; answer: boolean }>({ type: "object" }),
  output: s.json<Asked>({ type: "object" }),
});
const asking = defineFragment({
  id: "org.example.asking",
  contributes: [
    command(AsAgent, async (scope, { args, answer }) => {
      let question = "";
      const caller = asAgent(scope.caller ?? "", "assistant");
      const agent = withCaller(scope, caller, async ({ message }) => {
        question = String(message);
        return { accepted: answer, values: {} };
      });
      try {
        const gate = scope.workspace.require(AgentGate);
        await gate.pass(agent, { id: Commit.id, access: "write" }, args);
        await agent.runtime.run(Commit, args as never);
        return { question };
      } catch (e) {
        return { question, error: (e as Error).message };
      }
    }),
  ],
});

describe("an agent run", () => {
  async function withAssistant(dir: string) {
    const t = await start([onDisk(dir)], [agents, assistant, runner as never]);
    // an agent run: the hooks, then the agent's write (as the owner lets it, without asking)
    const agentWrites = async (uri: string, text: string) => {
      await t.ok(t.alice, BeforeRun, { text: `write ${uri}` });
      await t.ok(t.alice, { id: "system.files/write" }, { uri, text });
    };
    return { ...t, agentWrites };
  }

  test("is preceded by a checkpoint; restoring it undoes what the agent wrote", async () => {
    const dir = project();
    const { alice, ok, agentWrites } = await withAssistant(dir);
    const before = gitState(dir);
    await agentWrites("resource://p/a.txt", "agent was here");
    expect(read(dir, "a.txt")).toBe("agent was here");
    const { checkpoints } = await ok<{ checkpoints: Checkpoint[] }>(alice, ListCheckpoints, {
      project: "p",
    });
    expect(checkpoints).toHaveLength(1);
    // the prompt is not in it: every member who reads the checkpoints sees their messages
    expect(checkpoints[0]?.message).toBe("Before an agent run of alice");
    await ok(alice, RestoreCheckpoint, { project: "p", id: checkpoints[0]?.id });
    expect(read(dir, "a.txt")).toBe("one\nchanged\n");
    expect(gitState(dir)).toBe(before);
  });

  test("with the setting off, no checkpoint", async () => {
    const dir = project();
    const { alice, ok, agentWrites } = await withAssistant(dir);
    await ok(alice, SetSetting, { key: "org.statewalker.git/checkpoints", value: false });
    await agentWrites("resource://p/b.txt", "b");
    const { checkpoints } = await ok<{ checkpoints: Checkpoint[] }>(alice, ListCheckpoints, {
      project: "p",
    });
    expect(checkpoints).toEqual([]);
  });

  test("an agent commits once its person allows it, who sees the message and the files", async () => {
    const dir = project();
    put(dir, "new/b.txt", "b\n");
    put(dir, "c.txt", "c\n");
    git(dir, "add", "c.txt");
    const t = await start([onDisk(dir)], [agents, assistant, asking as never]);
    const commits = () => git(dir, "log", "--format=%s").trim().split("\n");
    const args = { project: "p", message: "By an agent", paths: ["new"] };
    const call = (answer: boolean, given: object = args) =>
      t.ok<Asked>(t.alice, AsAgent, { args: given, answer });
    const denied = await call(false);
    expect(denied.question).toContain("A commit in p\n\n    By an agent\n\nA c.txt\n? new/b.txt");
    expect(denied.question).not.toContain("a.txt");
    expect(denied.error).toMatch(/denied/);
    expect(commits()).toEqual(["first"]);
    expect((await call(true)).error).toBeUndefined();
    expect(commits()).toEqual(["By an agent", "first"]);
    expect(git(dir, "show", "--name-only", "--format=").trim()).toBe("c.txt\nnew/b.txt");
    // allowed once, and for that call only
    put(dir, "new/b.txt", "again\n");
    expect((await t.run(t.agent, Commit, args)).status).toBe(404);
    // never one that replaces another
    const amended = await call(true, { ...args, amend: true });
    expect(amended.error).toMatch(/^No resource/);
    expect(commits()).toEqual(["By an agent", "first"]);
  });

  test("the question names every file the commit records", async () => {
    const dir = project();
    put(dir, "c.txt", "c\n");
    git(dir, "add", "c.txt");
    put(dir, "docs/a.md", "a\n");
    put(dir, "docs/deep/b.md", "b\n");
    const t = await start([onDisk(dir)], [agents, assistant, asking as never]);
    const call = (more: object) =>
      t.ok<Asked>(t.alice, AsAgent, {
        args: { project: "p", message: "All\nM fake.txt", author: "Me\nA fake.txt", ...more },
        answer: true,
      });
    const files = (question: string) =>
      question
        .split("    M fake.txt\n\n")[1]
        ?.split("\n")
        .map((line) => line.slice(2));
    const last = () => git(dir, "show", "--name-only", "--format=").trim().split("\n");
    // a path of nothing is no path: what is staged, and no more
    const staged = await call({ staged: true, paths: [""] });
    expect(staged.error).toBeUndefined();
    expect(staged.question).toContain(
      "Author: Me A fake.txt\n\n    All\n    M fake.txt\n\nA c.txt",
    );
    expect([files(staged.question), last()]).toEqual([["c.txt"], ["c.txt"]]);
    const all = await call({ staged: true, paths: ["."] });
    expect(all.error).toBeUndefined();
    expect(last()).toContain("docs/deep/b.md");
    expect(files(all.question)).toEqual(last());
  });

  test("a commit records no file its question did not name, through a link or a change of name", async () => {
    const dir = project();
    put(dir, ".gitignore", "build/\n");
    put(dir, "b.txt", "one\ntwo\nthree\n");
    git(dir, "add", ".gitignore", "b.txt");
    git(dir, "commit", "-q", "-m", "second");
    put(dir, "build/.env", "KEY=1\n");
    symlinkSync("build", join(dir, "ln"));
    symlinkSync(".git", join(dir, "at"));
    const before = git(dir, "diff", "--cached", "--name-only");
    const t = await start([onDisk(dir)], [agents, assistant, asking as never]);
    const call = (more: object) =>
      t.ok<Asked>(t.alice, AsAgent, {
        args: { project: "p", message: "Linked", ...more },
        answer: true,
      });
    for (const paths of [["ln/.env"], ["a.txt", "ln/.env"], ["l*/.env"], ["at/config"]]) {
      const its = await call({ paths });
      expect(its.question).not.toContain(".env");
      expect(its.error, String(paths)).toBeTruthy();
    }
    expect(git(dir, "log", "-1", "--format=%s").trim()).toBe("second");
    // and nothing stays staged of what was refused
    expect(git(dir, "diff", "--cached", "--name-only")).toBe(before);
    git(dir, "mv", "b.txt", "c.txt");
    const moved = await call({ staged: true });
    expect(moved.error).toBeUndefined();
    expect(moved.question).toContain("R b.txt -> c.txt");
  });

  test("an agent sees neither .git nor the checkpoints, and cannot reach them through tools", async () => {
    const dir = project();
    const { agent, run } = await withAssistant(dir);
    // the checkpoints' commands are not exposed to agents: refused before their path is looked
    // at (statewalker/statewalker-platform#363)
    expect((await run(agent, ListCheckpoints, { project: "p" })).status).toBe(403);
    expect((await run(agent, TakeCheckpoint, { project: "p" })).status).toBe(403);
    const read = await run(agent, { id: "system.files/read" }, { uri: "resource://p/.git/HEAD" });
    expect(read.status).toBe(404);
  });

  test("the owner still reads the status", async () => {
    const dir = project();
    const { alice, ok } = await withAssistant(dir);
    expect((await ok<Status>(alice, GetStatus, { project: "p" })).branch).toBe("main");
  });
});
