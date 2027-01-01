// Undoing what one run of an agent changed (statewalker/statewalker-root#1236): the assistant's
// `RunTurn` says what its turn changed, by the checkpoints of this fragment taken before and after
// it, and `UndoRun` puts back those files alone. The harness is played by this test: a turn that
// calls a tool, writes files as the agent does, and ends.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import { defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import assistantRuntime from "@statewalker/fragment.assistant";
import {
  DecideCalls,
  type RunChanges,
  RunTurn,
  ShowRunChange,
  UndoRun,
} from "@statewalker/fragment.assistant/api";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import compare from "@statewalker/fragment.compare";
import { ReadSide, type SideText } from "@statewalker/fragment.compare/api";
import { Agents } from "@statewalker/system.agents/api";
import { ProjectFiles, Rename, WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { writeText } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

// biome-ignore lint/suspicious/noExplicitAny: a turn's events and host, as the harness has them
type Json = any;

const assistant = withServer(assistantRuntime, assistantServer);
const onDisk = (name: string, root: string) => ({ name, files: { backend: "node", root } });
const at = (path: string) => `resource://p/${path}`;

/** A runtime with the projects `p` and `q`, whose agent does `work` in a turn. */
async function agentAt() {
  const p = folder();
  const q = folder();
  git(p, "init", "-q", "-b", "main");
  for (const name of ["a.txt", "b [1].txt", "docs/c.txt", "own.txt"]) put(p, name, `${name}\n`);
  put(q, "q.txt", "q\n");
  let work: () => unknown = () => {};
  const harness = defineFragment({
    id: "system.agents",
    contributes: [
      provide(Agents, {
        level: "workspace",
        create: (workspace) =>
          ({
            status: async () => ({ available: true, configured: true }),
            send: async ({ caller }: Json, text: string, __: Json, host: Json) => {
              // (its own work: another turn may begin meanwhile)
              const mine = work;
              const reached = new CompositeFilesApi(new MemFilesApi());
              for (const m of workspace.mounts())
                reached.mount(
                  `/${m.name}`,
                  m.require(ProjectFiles).as(asAgent(caller, "assistant")),
                );
              if (text !== "talk") await host.beforeTools();
              if (text === "draft")
                await writeText(await host.files(reached), "/p/a.txt", "agent\n");
              else await mine();
              return [
                { role: "user", text, at: 1 },
                { role: "agent", text: "Done.", at: 2 },
              ];
            },
          }) as never,
      }),
    ],
  });
  const t = await start([onDisk("p", p), onDisk("q", q)], [harness, assistant, compare] as never);
  const read = (path: string, dir = p) => readFileSync(join(dir, path), "utf8");
  const turn = async (does: () => unknown, { as = t.alice, text = "work" } = {}) => {
    work = does;
    const { events } = await t.ok<{ events: Json[] }>(as, RunTurn, { text });
    expect(events[0].changes).toBeUndefined();
    return events.at(-1).changes as RunChanges | undefined;
  };
  const undo = (changes: RunChanges | undefined, more: object = {}, as = t.alice) =>
    t.ok<{ since?: string[]; undone?: RunChanges }>(as, UndoRun, {
      by: changes?.by,
      mark: changes?.mark,
      ...more,
    });
  return { ...t, p, q, read, turn, undo };
}

test("a turn says which files it changed; undone, those alone are put back, and the undo is undone", async () => {
  const { p, q, read, turn, undo } = await agentAt();
  put(p, "own.txt", "mine, before the turn\n");
  const changes = await turn(() => {
    put(p, "a.txt", "agent\n");
    put(p, "b [1].txt", "agent\n");
    put(p, "new/deep.txt", "agent\n");
    rmSync(join(p, "docs/c.txt"));
    put(q, "q.txt", "agent\n");
  });
  expect(changes).toMatchObject({ by: ID, count: 5 });
  expect(changes?.files).toEqual([
    ...[at("a.txt"), at("b [1].txt"), at("docs/c.txt"), at("new/deep.txt")],
    "resource://q/q.txt",
  ]);
  // work of the person's since, in another file
  put(p, "own.txt", "mine, after the turn\n");

  const { undone, since } = await undo(changes);
  expect(since).toBeUndefined();
  expect(undone).toMatchObject({ by: ID, count: 5, files: changes?.files });
  expect([read("a.txt"), read("b [1].txt"), read("docs/c.txt"), read("q.txt", q)]).toEqual([
    "a.txt\n",
    "b [1].txt\n",
    "docs/c.txt\n",
    "q\n",
  ]);
  expect(existsSync(join(p, "new"))).toBe(false);
  expect(read("own.txt")).toBe("mine, after the turn\n");

  await undo(undone);
  expect([read("a.txt"), read("new/deep.txt"), read("q.txt", q)]).toEqual(Array(3).fill("agent\n"));
  expect(existsSync(join(p, "docs/c.txt"))).toBe(false);
  expect(read("own.txt")).toBe("mine, after the turn\n");
  // the project's own repository knows nothing of it
  expect(git(p, "for-each-ref")).toBe("");
});

test("a file changed since is named, and put back only once the person says so", async () => {
  const { p, read, turn, undo } = await agentAt();
  const work = () => {
    put(p, "a.txt", "agent\n");
    put(p, "docs/c.txt", "agent\n");
  };
  const first = await turn(work);
  put(p, "a.txt", "mine since\n");
  // nothing is done before the answer
  expect(await undo(first)).toEqual({ since: [at("a.txt")] });
  expect([read("a.txt"), read("docs/c.txt")]).toEqual(["mine since\n", "agent\n"]);
  // left as it is
  const left = await undo(first, { leave: [at("a.txt")] });
  expect(left.undone).toMatchObject({ count: 1, files: [at("docs/c.txt")] });
  expect([read("a.txt"), read("docs/c.txt")]).toEqual(["mine since\n", "docs/c.txt\n"]);

  const second = await turn(work);
  put(p, "a.txt", "mine again\n");
  const { undone } = await undo(second, { over: [at("a.txt")] });
  expect(undone).toMatchObject({ count: 2 });
  expect(read("a.txt")).toBe("mine since\n");
  // what it replaced is not lost
  await undo(undone);
  expect(read("a.txt")).toBe("mine again\n");
});

test("the only file, changed since and left as it is: nothing is done, and nothing is left to ask", async () => {
  const { p, read, turn, undo } = await agentAt();
  const changes = await turn(() => put(p, "a.txt", "agent\n"));
  put(p, "a.txt", "mine since\n");
  expect(await undo(changes, { leave: [at("a.txt")] })).toEqual({ since: [] });
  expect(read("a.txt")).toBe("mine since\n");
});

test("what somebody else wrote while the turn went on is not the turn's", async () => {
  const { alice, bob, agent, ok, p, read, turn, undo } = await agentAt();
  const write = (as: string, path: string, text: string) =>
    ok(as, WriteFile, { uri: at(path), text });
  await write(bob, "docs/c.txt", "bob's, before\n");
  const changes = await turn(async () => {
    await write(agent, "a.txt", "agent\n");
    await write(agent, "docs/c.txt", "agent\n");
    put(p, "new.txt", "agent, through a tool nobody heard\n");
    await write(bob, "own.txt", "bob's\n");
    await write(alice, "a.txt", "agent, then alice\n");
  });
  expect(changes).toMatchObject({
    count: 3,
    files: [at("a.txt"), at("docs/c.txt"), at("new.txt")],
  });
  // one that both wrote is asked about, though nothing changed since the turn
  expect(await undo(changes)).toEqual({ since: [at("a.txt")] });
  await undo(changes, { leave: [at("a.txt")] });
  expect([read("a.txt"), read("docs/c.txt"), read("own.txt")]).toEqual([
    "agent, then alice\n",
    "bob's, before\n",
    "bob's\n",
  ]);
  expect(existsSync(join(p, "new.txt"))).toBe(false);
});

test("a file that was ignored before the turn is not the turn's when its rule goes", async () => {
  const { p, read, turn, undo } = await agentAt();
  put(p, ".gitignore", ".env\n/out/\n");
  put(p, "docs/.gitignore", "*.log\n!kept.log\n");
  for (const path of [".env", "out/deep/x.js", "docs/a.log"]) put(p, path, "mine\n");
  const changes = await turn(() => {
    put(p, ".gitignore", "dist/\n");
    put(p, "docs/.gitignore", "");
    put(p, "docs/kept.log", "agent\n");
  });
  expect(changes?.files).toEqual(
    [".gitignore", "docs/.gitignore", "docs/kept.log"].map((path) => at(path)),
  );
  await undo(changes);
  expect(read(".gitignore")).toBe(".env\n/out/\n");
  for (const path of [".env", "out/deep/x.js", "docs/a.log"]) expect(read(path)).toBe("mine\n");
  expect(existsSync(join(p, "docs/kept.log"))).toBe(false);
});

test("a file that became a folder is a file again, and a folder that became a file a folder", async () => {
  const { p, read, turn, undo } = await agentAt();
  const changes = await turn(() => {
    rmSync(join(p, "a.txt"));
    put(p, "a.txt/in.txt", "agent\n");
    rmSync(join(p, "docs"), { recursive: true });
    put(p, "docs", "agent\n");
  });
  expect(changes?.count).toBe(4);
  const { undone } = await undo(changes);
  expect([read("a.txt"), read("docs/c.txt")]).toEqual(["a.txt\n", "docs/c.txt\n"]);
  await undo(undone);
  expect([read("a.txt/in.txt"), read("docs")]).toEqual(["agent\n", "agent\n"]);
});

test("what somebody put in the place of a file is named, and goes only with their yes; what cannot come back never goes", async () => {
  const { h, alice, bob, ok, p, q, read, turn, undo } = await agentAt();
  const write = (path: string, text = "theirs\n") => ok(alice, WriteFile, { uri: at(path), text });
  put(p, ".gitignore", ".env\n");
  const changes = await turn(
    () => {
      for (const path of ["a.txt", "b [1].txt", "own.txt"]) rmSync(join(p, path));
      put(p, "a.txt/in.txt", "agent\n");
      rmSync(join(p, "docs"), { recursive: true });
      put(q, "q.txt", "agent\n");
    },
    { as: bob },
  );
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/own.txt/secret.txt", mode: "read", user: "bob" },
  ]);
  await write("a.txt/theirs.txt");
  await write("docs");
  // one that bob may not write, and one that no checkpoint holds
  await write("own.txt/secret.txt");
  await write("b [1].txt/.env");
  const since = [at("a.txt/theirs.txt"), at("docs")];
  expect(await undo(changes, {}, bob)).toEqual({ since });
  expect(read("q.txt", q)).toBe("agent\n");
  expect(read("a.txt/in.txt")).toBe("agent\n");
  // a yes by hand to these is none
  const over = [...since, at("own.txt/secret.txt"), at("b [1].txt/.env")];
  const { undone } = await undo(changes, { over }, bob);
  expect([read("a.txt"), read("docs/c.txt"), read("q.txt", q)]).toEqual([
    "a.txt\n",
    "docs/c.txt\n",
    "q\n",
  ]);
  expect([read("own.txt/secret.txt"), read("b [1].txt/.env")]).toEqual(["theirs\n", "theirs\n"]);
  await undo(undone, {}, bob);
  expect([read("a.txt/theirs.txt"), read("docs")]).toEqual(["theirs\n", "theirs\n"]);
});

test("a changed file that a folder replaced since is asked about once, with what is in the folder", async () => {
  const { alice, ok, p, read, turn, undo } = await agentAt();
  const changes = await turn(() => {
    put(p, "a.txt", "agent\n");
    put(p, "docs/c.txt", "agent\n");
  });
  rmSync(join(p, "a.txt"));
  await ok(alice, WriteFile, { uri: at("a.txt/theirs.txt"), text: "theirs\n" });
  const { since } = await undo(changes);
  expect(since).toEqual([at("a.txt"), at("a.txt/theirs.txt")]);
  await undo(changes, { over: since });
  expect([read("a.txt"), read("docs/c.txt")]).toEqual(["a.txt\n", "docs/c.txt\n"]);
});

test("a file whose place somebody took, left as it is, leaves what is there", async () => {
  const { alice, ok, p, read, turn, undo } = await agentAt();
  const changes = await turn(() => {
    rmSync(join(p, "a.txt"));
    put(p, "own.txt", "agent\n");
  });
  await ok(alice, WriteFile, { uri: at("a.txt/theirs.txt"), text: "theirs\n" });
  const { undone } = await undo(changes, { leave: [at("a.txt/theirs.txt")] });
  expect(undone).toMatchObject({ files: [at("own.txt")] });
  expect(read("a.txt/theirs.txt")).toBe("theirs\n");
});

test("a folder that somebody moved while the turn went on, and what they undid, are not the turn's", async () => {
  const { agent, bob, ok, p, read, turn, undo } = await agentAt();
  const his = await turn(() => put(p, "own.txt", "bob's agent\n"), { as: bob });
  const changes = await turn(async () => {
    await ok(agent, WriteFile, { uri: at("a.txt"), text: "agent\n" });
    await ok(bob, Rename, { uri: at("docs"), name: "archive" });
    await undo(his, {}, bob);
  });
  expect(changes).toMatchObject({ count: 1, files: [at("a.txt")] });
  await undo(changes);
  expect([read("a.txt"), read("archive/c.txt"), read("own.txt")]).toEqual([
    "a.txt\n",
    "docs/c.txt\n",
    "own.txt\n",
  ]);
});

test("of two turns of one member at once, each asks before it undoes what either may have written", async () => {
  const { agent, ok, read, turn, undo, run, alice } = await agentAt();
  const write = (path: string) => ok(agent, WriteFile, { uri: at(path), text: "agent\n" });
  let second: Promise<RunChanges | undefined> | undefined;
  const first = await turn(async () => {
    await write("a.txt");
    second = turn(() => write("own.txt"));
    await second;
    await write("docs/c.txt");
  });
  expect(first?.count).toBe(3);
  expect(await undo(first)).toEqual({ since: [at("own.txt")] });
  expect(await undo(await second)).toEqual({ since: [at("own.txt")] });
  expect(read("own.txt")).toBe("agent\n");
  // a turn that failed is over: the next one is alone
  await expect(turn(() => Promise.reject(new Error("lost")))).rejects.toThrow("500");
  expect((await run(alice, WriteFile, { uri: at("a.txt"), text: "mine\n" })).status).toBe(200);
  const third = await turn(() => write("a.txt"));
  expect((await undo(third)).undone).toMatchObject({ count: 1 });
  expect(read("a.txt")).toBe("mine\n");
});

test("what is as it was already is not undone twice", async () => {
  const { alice, p, run, turn, undo } = await agentAt();
  const changes = await turn(() => put(p, "a.txt", "agent\n"));
  await undo(changes);
  const again = await run(alice, UndoRun, { by: changes?.by, mark: changes?.mark });
  expect(again.code).toBe("nothing-to-undo");
});

test("no changes are told of a turn that calls no tool, changes nothing, or runs without checkpoints", async () => {
  const { alice, p, ok, turn } = await agentAt();
  expect(await turn(() => {}, { text: "talk" })).toBeUndefined();
  expect(await turn(() => {})).toBeUndefined();
  await ok(alice, SetSetting, { key: `${ID}/checkpoints`, value: false });
  expect(await turn(() => put(p, "a.txt", "agent\n"))).toBeUndefined();
});

test("only what the member may write is told and undone, and no agent undoes", async () => {
  const { h, bob, agent, p, read, run, turn, undo, alice } = await agentAt();
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/docs", mode: "hidden", user: "bob" },
    { path: "resource://p/own.txt", mode: "read", user: "bob" },
  ]);
  const changes = await turn(
    () => {
      for (const path of ["a.txt", "docs/c.txt", "own.txt"]) put(p, path, "changed\n");
    },
    { as: bob },
  );
  expect(changes).toMatchObject({ count: 1, files: [at("a.txt")] });
  const args = { by: changes?.by, mark: changes?.mark };
  expect((await run(agent, UndoRun, args)).status).toBe(403);
  await undo(changes, {}, bob);
  expect([read("a.txt"), read("docs/c.txt"), read("own.txt")]).toEqual([
    "a.txt\n",
    "changed\n",
    "changed\n",
  ]);
  expect((await run(alice, UndoRun, { by: "org.example.none", mark: "x" })).code).toBe(
    "unknown-run",
  );
  expect((await run(alice, UndoRun, { by: ID, mark: "x" })).code).toBe("unknown-run");
});

test("a changed file opens as the run found it beside as the run left it", async () => {
  const { h, alice, bob, p, ok, run, turn, undo } = await agentAt();
  const changes = await turn(() => {
    put(p, "a.txt", "agent\n");
    put(p, "new.txt", "agent\n");
  });
  put(p, "a.txt", "since\n");
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const { surfaceId } = await ok<{ surfaceId: string }>(alice, ShowRunChange, {
    by: changes?.by,
    mark: changes?.mark,
    uri: at("a.txt"),
  });
  await tab.until(() => !!(tab.model(surfaceId) as Json)?.after);
  const { before, after } = tab.model(surfaceId) as Json;
  expect([before.label, after.label]).toEqual(["Before this answer", "After this answer"]);
  const text = (side: object) => ok<SideText>(alice, ReadSide, { side });
  expect(await text(before)).toMatchObject({ text: "a.txt\n" });
  expect(await text(after)).toMatchObject({ text: "agent\n" });
  expect(await text({ ...before, uri: at("new.txt") })).toEqual({ kind: "absent" });
  // an undo's sides are named as such
  const { undone } = await undo(changes, { over: [at("a.txt")] });
  const its = await ok<{ surfaceId: string }>(alice, ShowRunChange, {
    by: ID,
    mark: undone?.mark,
    uri: at("a.txt"),
  });
  await tab.until(() => !!(tab.model(its.surfaceId) as Json)?.after);
  expect((tab.model(its.surfaceId) as Json).after.label).toBe("After the undo");
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/a.txt", mode: "hidden", user: "bob" },
  ]);
  expect((await run(bob, ReadSide, { side: before })).status).toBe(404);
});

test("files accepted from an agent's draft are undone like a turn's changes (statewalker/statewalker-root#1243)", async () => {
  const { alice, ok, read, turn, undo } = await agentAt();
  const key = "org.statewalker.assistant/policy-write";
  await ok(alice, SetSetting, { key, value: "review", scope: "user" });
  expect(await turn(() => {}, { text: "draft" })).toBeUndefined();
  expect(read("a.txt")).toBe("a.txt\n");
  const files = { thread: "", uris: [at("a.txt")] };
  const { changes } = await ok<{ changes: RunChanges }>(alice, DecideCalls, {
    ids: [],
    files,
    accept: true,
  });
  expect(changes).toMatchObject({ by: ID, count: 1, files: [at("a.txt")] });
  expect(read("a.txt")).toBe("agent\n");
  await undo(changes);
  expect(read("a.txt")).toBe("a.txt\n");
});
