// Checkpoints (statewalker/statewalker-root#858): snapshots of a project in a hidden repository of
// the fragment's instance, taken before an agent runs, and restored; the project's own `.git` is
// never touched; agents see no checkpoints. The agent runs through the assistant on the test
// application, its write tool allowed by the owner's policy.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import assistant from "@statewalker/fragment.assistant";
import { Send, type SessionEvent } from "@statewalker/fragment.assistant/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { describe, expect, test } from "vitest";
import {
  CHECKPOINTS,
  type Checkpoint,
  GetStatus,
  ListCheckpoints,
  RestoreCheckpoint,
  type Status,
  TakeCheckpoint,
} from "../src/api.js";
import { start } from "./app.js";
import { folder, git, put } from "./cli.js";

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

  test("an unknown checkpoint is refused, and nothing changes", async () => {
    const dir = project();
    const { alice, run } = await start([onDisk(dir)]);
    await run(alice, TakeCheckpoint, { project: "p" });
    const r = await run(alice, RestoreCheckpoint, { project: "p", id: "0".repeat(40) });
    expect(r.status).toBe(500);
    expect(r.error).toMatch(/No checkpoint/);
  });
});

describe("an agent run", () => {
  async function withAssistant(dir: string) {
    const t = await start([onDisk(dir)], [assistant]);
    // the owner lets the agent write without asking (there is no page to ask)
    await t.ok(t.alice, SetSetting, {
      key: "org.statewalker.assistant/policy-write",
      value: "allow",
      scope: "user",
    });
    const send = async (text: string) =>
      (await t.ok<{ events: SessionEvent[] }>(t.alice, Send, { text })).events;
    return { ...t, send };
  }

  test("is preceded by a checkpoint; restoring it undoes what the agent wrote", async () => {
    const dir = project();
    const { alice, ok, send } = await withAssistant(dir);
    const before = gitState(dir);
    const call = `call system.files/write {"uri":"resource://p/a.txt","text":"agent was here"}`;
    const events = await send(call);
    expect(events.at(-1)?.text).toMatch(/answered/);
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
    const { alice, ok, send } = await withAssistant(dir);
    await ok(alice, SetSetting, { key: "org.statewalker.git/checkpoints", value: false });
    await send(`call system.files/write {"uri":"resource://p/b.txt","text":"b"}`);
    const { checkpoints } = await ok<{ checkpoints: Checkpoint[] }>(alice, ListCheckpoints, {
      project: "p",
    });
    expect(checkpoints).toEqual([]);
  });

  test("an agent sees neither .git nor the checkpoints, and cannot reach them through tools", async () => {
    const dir = project();
    const { agent, run, send } = await withAssistant(dir);
    // the checkpoints' commands are not exposed to agents: refused before their path is looked
    // at (statewalker/statewalker-platform#363)
    expect((await run(agent, ListCheckpoints, { project: "p" })).status).toBe(403);
    expect((await run(agent, TakeCheckpoint, { project: "p" })).status).toBe(403);
    expect((await run(agent, GetStatus, { project: "p" })).status).toBe(404);
    const read = await run(agent, { id: "system.files/read" }, { uri: "resource://p/.git/HEAD" });
    expect(read.status).toBe(404);
    // through the assistant: its tool calls run as the user's agent
    const events = await send(`call system.files/read {"uri":"resource://p/.git/HEAD"}`);
    expect(events.at(-1)?.text).toMatch(/failed/);
    const status = await send(`call org.statewalker.git/status {"project":"p"}`);
    expect(status.at(-1)?.text).toMatch(/failed/);
  });

  test("the owner still reads the status while their agent may not", async () => {
    const dir = project();
    const { alice, ok } = await withAssistant(dir);
    expect((await ok<Status>(alice, GetStatus, { project: "p" })).branch).toBe("main");
  });
});
