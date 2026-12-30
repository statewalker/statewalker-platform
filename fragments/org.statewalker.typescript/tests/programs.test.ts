// What goes from the runtime half to the server part, which runs TypeScript: a program's files
// once, then what changed; all of them again when the server part has them no more.

import type { Workspace } from "@statewalker/core.sdk";
import { beforeEach, expect, test } from "vitest";
import type { Change, Question } from "../src/halves.js";
import { PART } from "../src/halves.js";
import { useTypeScriptLibs } from "../src/libs.js";
import { nodeLibs } from "../src/node.js";
import { ask, changesOf } from "../src/programs.js";
import { KEEP, server } from "../src/server.js";

beforeEach(() => useTypeScriptLibs(nodeLibs));

/** A workspace whose server part is this process's (its instance's `storage`), what goes between
 * them cloned and noted, `late` ms on the way. */
function joined(storage = {}, late?: number) {
  const changes: Change[] = [];
  const work = async (key: string, change: Change, question?: Question) => {
    changes.push(change);
    if (late) await new Promise((go) => setTimeout(go, late));
    const context = { storage } as unknown as Parameters<typeof server.work>[0];
    return structuredClone(
      await server.work(context, key, structuredClone(change), structuredClone(question)),
    );
  };
  const workspace = { requireFor: () => ({ work }) } as unknown as Workspace;
  const symbols = async (key: string, files: Record<string, string>, path = "a.ts") =>
    (
      await ask(workspace, key, new Map(Object.entries(files)), { name: "symbols", args: [path] })
    ).answer.map((s) => s.name);
  /** The files of each call since the last look. */
  const sent = () =>
    changes.splice(0).map(({ put, removed }) => [put.map(([path]) => path), removed]);
  return {
    workspace,
    symbols,
    sent,
    /** The instance sleeps: what it kept in memory is gone. */
    sleep: () => {
      storage = {};
    },
  };
}

test("the files are sent once, then what changed, and all again after a sleep", async () => {
  const { symbols, sent, sleep } = joined();
  const files = { "a.ts": "const a = 1;", "b.ts": "const b = 1;" };
  expect(await symbols("alice", files)).toEqual(["a"]);
  expect(sent()).toEqual([[["a.ts", "b.ts"], []]]);
  expect(await symbols("alice", files, "b.ts")).toEqual(["b"]);
  expect(sent()).toEqual([[[], []]]);
  expect(await symbols("alice", { "a.ts": "const c = 1;" })).toEqual(["c"]);
  expect(sent()).toEqual([[["a.ts"], ["b.ts"]]]);
  expect(await symbols("alice", { "a.ts": "const c = 1;" }, "b.ts")).toEqual([]);
  sent();
  sleep();
  expect(await symbols("alice", { "a.ts": "const c = 1;" })).toEqual(["c"]);
  expect(sent()).toEqual([
    [[], []],
    [["a.ts"], []],
  ]);
}, 60_000);

test("an unsaved text is for its question only", async () => {
  const { workspace, symbols } = joined();
  const files = { "a.ts": "const a = 1;" };
  const edited = await ask(workspace, "alice", new Map(Object.entries(files)), {
    name: "symbols",
    args: ["a.ts"],
    text: "const edited = 1;",
  });
  expect(edited.answer.map((s) => s.name)).toEqual(["edited"]);
  expect(await symbols("alice", files)).toEqual(["a"]);
}, 60_000);

test("questions asked at once are answered from their own files, each caller's apart", async () => {
  const { symbols } = joined();
  const answers = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      symbols(i % 2 ? "alice" : "bob", { "a.ts": `const v${i} = 1;` }),
    ),
  );
  expect(answers).toEqual(Array.from({ length: 12 }, (_, i) => [`v${i}`]));
}, 60_000);

test("more programs than are kept: each still answers", async () => {
  const { symbols, sent } = joined();
  const files = { "a.ts": "const a = 1;" };
  for (let i = 0; i <= KEEP; i++) await symbols(`user${i}`, files);
  sent();
  expect(await symbols("user0", files)).toEqual(["a"]);
  expect(sent()).toEqual([[["a.ts"], []]]);
}, 60_000);

test("many files go in several calls, each within the limit", async () => {
  const text = `//${"x".repeat(PART / 4)}\n`;
  const files = new Map(Array.from({ length: 9 }, (_, i) => [`${i}.ts`, text]));
  const parts = changesOf(new Map([["old.ts", ""]]), files);
  expect(parts.map((p) => p.put.length)).toEqual([3, 3, 3]);
  expect(parts.flatMap((p) => p.removed)).toEqual(["old.ts"]);
  expect(changesOf(files, files)).toEqual([{ put: [], removed: [] }]);
  const { symbols, sent } = joined();
  expect(await symbols("alice", { ...Object.fromEntries(files), "a.ts": "const a = 1;" })).toEqual([
    "a",
  ]);
  expect(sent()).toHaveLength(4 - 1);
}, 60_000);

test("a workspace made again: what the one before still asks never reaches its answers", async () => {
  // rules hid secret.ts from bob, then the runtime made its workspace anew, over the same instance
  const instance = {};
  const before = joined(instance, 1);
  const after = joined(instance, 1);
  const all = { "a.ts": "const a = 1;", "secret.ts": "const secret = 1;" };
  const visible = { "a.ts": "const a = 1;" };
  for (let queued = 1; queued <= 8; queued++) {
    const old = Array.from({ length: queued }, () => before.symbols("bob", all, "secret.ts"));
    for (let i = 0; i < 4; i++)
      expect(await after.symbols("bob", visible, "secret.ts")).toEqual([]);
    for (const answer of await Promise.all(old)) expect(answer).toEqual(["secret"]);
  }
}, 60_000);

test("many callers at once on a project sent in several calls: each is answered", async () => {
  const { symbols } = joined({}, 1);
  const text = `//${"x".repeat(PART * 0.6)}\n`;
  const files = { "0.ts": text, "1.ts": text, "2.ts": text, "a.ts": "const a = 1;" };
  const answers = await Promise.all(
    Array.from({ length: 2 * KEEP + 4 }, (_, i) => symbols(`user${i}`, files)),
  );
  expect(answers).toEqual(answers.map(() => ["a"]));
}, 60_000);
