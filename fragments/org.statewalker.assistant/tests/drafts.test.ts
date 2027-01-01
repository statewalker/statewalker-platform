// The draft of a conversation (statewalker/statewalker-root#1243), on plain Node: what its agent
// writes stays over the files as they are, which only it sees; its member accepts or discards it by
// file, one somebody changed since only when they say so, under the path rules of then.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import {
  command,
  commandToken,
  defineFragment,
  provide,
  withCaller,
  withServer,
} from "@statewalker/core.sdk";
import { asAgent, onlyReading } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import compare from "@statewalker/fragment.compare";
import { ReadSide } from "@statewalker/fragment.compare/api";
import agentsRuntime from "@statewalker/system.agents";
import { DRAFT_MODE } from "@statewalker/system.agents/api";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import { ProjectFiles, ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { type FilesApi, readText, writeText } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  AgentRunHooks,
  ID as ASSISTANT,
  DecideCalls,
  type DraftEntry,
  ListWaiting,
  MAX_DRAFT_FILE,
} from "../src/api.js";
import { DraftFiles } from "../src/drafts.js";
import texts from "../src/l10n/index.js";
import { turnHost } from "../src/session.js";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

/** A draft over files in memory, kept in memory. */
async function layer(there: Record<string, string>) {
  const base = new MemFilesApi();
  for (const [path, text] of Object.entries(there)) await writeText(base, path, text);
  const kept = new Map<string, { entry: DraftEntry; content?: Uint8Array }>();
  const files = new DraftFiles({
    base,
    kept: {
      entries: async () => [...kept.values()].map(({ entry }) => entry),
      content: async (path) => kept.get(path)?.content ?? null,
      put: async (entry, content) => {
        kept.set(entry.path, {
          entry: { ...entry, thread: "", uri: "" },
          ...(content ? { content } : {}),
        });
        return true;
      },
      drop: async (paths) => {
        for (const path of paths) kept.delete(path);
      },
    },
    covers: (path) => !path.startsWith("/scratch"),
    visible: () => true,
    assertWrite: (path) => {
      if (path.includes("locked")) throw new Error(`${path} is read-only`);
    },
    within: [],
  });
  return {
    base,
    files,
    kept: () => [...kept].map(([path, k]) => `${k.entry.kind} ${path}`).sort(),
  };
}
async function tree(files: FilesApi, path = "/", options: object = { recursive: true }) {
  const out: string[] = [];
  for await (const e of files.list(path, options))
    out.push(e.kind === "file" ? e.path : `${e.path}/`);
  return out;
}

test("the draft lies over the files: they are read, listed, moved and removed as if changed", async () => {
  const { base, files, kept } = await layer({
    "/n/a.md": "a",
    "/n/b.md": "b",
    "/n/dir/c.md": "c",
    "/n/dir/deep/d.md": "d",
  });
  const before = await tree(base);
  await writeText(files, "/n/a.md", "A!");
  await writeText(files, "/n/new/x.md", "0123456789");
  expect(await readText(files, "/n/a.md")).toBe("A!");
  const part = [];
  for await (const bytes of files.read("/n/new/x.md", { start: 3, length: 4 })) part.push(bytes);
  expect(new TextDecoder().decode(part[0])).toBe("3456");
  expect(await tree(files)).toEqual([
    "/n/",
    "/n/a.md",
    "/n/b.md",
    "/n/dir/",
    "/n/dir/c.md",
    "/n/dir/deep/",
    "/n/dir/deep/d.md",
    "/n/new/",
    "/n/new/x.md",
  ]);
  expect(await tree(files, "/n", {})).toEqual(["/n/a.md", "/n/b.md", "/n/dir/", "/n/new/"]);
  expect(await tree(files, "/n", { recursive: true, after: "/n/dir/deep/d.md" })).toEqual([
    "/n/new/",
    "/n/new/x.md",
  ]);
  expect(await files.move("/n/dir", "/n/moved")).toBe(true);
  expect(await files.exists("/n/dir")).toBe(false);
  expect(await readText(files, "/n/moved/deep/d.md")).toBe("d");
  expect(await files.remove("/n/b.md")).toBe(true);
  expect(await files.remove("/n/b.md")).toBe(false);
  expect(await tree(files)).toEqual([
    "/n/",
    "/n/a.md",
    "/n/moved/",
    "/n/moved/c.md",
    "/n/moved/deep/",
    "/n/moved/deep/d.md",
    "/n/new/",
    "/n/new/x.md",
  ]);
  // the files themselves are as they were
  expect(await tree(base)).toEqual(before);
  expect(await readText(base, "/n/a.md")).toBe("a");
  // a removed folder's file is back when it is written again
  await writeText(files, "/n/dir/c.md", "c2");
  expect(await tree(files, "/n/dir")).toEqual(["/n/dir/c.md"]);
  expect(kept()).toContain("gone /n/dir/deep/d.md");
});

test("what is made as it was, or made and removed, does not wait", async () => {
  const { files, kept } = await layer({ "/n/a.md": "a" });
  await writeText(files, "/n/a.md", "b");
  await writeText(files, "/n/a.md", "a");
  await files.mkdir("/n/d");
  await writeText(files, "/n/d/x.md", "x");
  await files.remove("/n/d/x.md");
  expect(await tree(files)).toEqual(["/n/", "/n/a.md", "/n/d/"]);
  await files.remove("/n/d");
  expect(kept()).toEqual([]);
});

test("a write is refused where the agent may not write, or when the file is too large, and says why", async () => {
  const { base, files, kept } = await layer({ "/n/locked/a.md": "a", "/n/f": "f" });
  await expect(writeText(files, "/n/locked/a.md", "b")).rejects.toThrow("read-only");
  await expect(files.remove("/n/locked")).rejects.toThrow("read-only");
  await expect(files.move("/n/locked", "/n/free")).rejects.toThrow("read-only");
  await expect(writeText(files, "/n/f/x", "b")).rejects.toThrow("ENOTDIR");
  await expect(files.write("/n/big", [new Uint8Array(MAX_DRAFT_FILE + 1)])).rejects.toThrow(
    /EFBIG: \/n\/big is too large to wait/,
  );
  expect(kept()).toEqual([]);
  // the agent's own scratch folder is not reviewed
  await writeText(files, "/scratch/a", "x");
  expect(await base.exists("/scratch/a")).toBe(true);
});

// ---- in an application ----

const [assistant, files] = await Promise.all(
  ["..", "../../system.files/"].map((at) => fragmentPackage(new URL(at, import.meta.url))),
);
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });
const EXAMPLE = "org.example.agent";
/** A turn of the agent that works on its files, as the harness gives them to it. */
const Turn = commandToken(`${EXAMPLE}/turn`, {
  title: "Turn",
  input: s.json<Json>({ type: "object" }),
  output: s.json<Json>({}),
});
/** A side of a comparison, as the member's agent reads it. */
const AsAgent = commandToken(`${EXAMPLE}/as-agent`, {
  title: "As Agent",
  input: s.json<Json>({ type: "object" }),
  output: s.json<Json>({}),
});
const STORE = "resource://notes";
const at = (path: string) => `${STORE}/${path}`;

async function setUp() {
  let hook: (() => Promise<unknown>) | undefined;
  const example = defineFragment({
    id: EXAMPLE,
    contributes: [
      provide(AgentRunHooks, {
        level: "workspace",
        create: () => ({
          async before() {
            const task = hook;
            hook = undefined;
            await task?.();
            return undefined;
          },
        }),
      }),
      command(AsAgent, (ctx, args: Json) =>
        withCaller(ctx, asAgent(ctx.caller as string, "assistant")).runtime.run(ReadSide, args),
      ),
      command(
        Turn,
        async (ctx, { write = {}, remove = [], read = [], thread = "a", plan }: Json) => {
          const scope = plan ? withCaller(ctx, onlyReading(ctx.caller as string)) : ctx;
          const host = turnHost(scope as never, "", thread);
          const base = new CompositeFilesApi(new MemFilesApi());
          const caller = asAgent(scope.caller as string, "assistant");
          for (const m of ctx.workspace.mounts())
            base.mount(`/${m.name}`, m.require(ProjectFiles).as(caller));
          const told = await host.instructions?.();
          const has = (await host.files?.(base)) as FilesApi;
          for (const [path, text] of Object.entries(write))
            await writeText(has, `/notes/${path}`, String(text));
          for (const path of remove) await has.remove(`/notes/${path}`);
          const seen: Json = {};
          for (const path of read)
            seen[path] = (await has.exists(`/notes/${path}`))
              ? await readText(has, `/notes/${path}`)
              : null;
          await host.ended([]);
          return { told, seen, mode: await host.modeNow() };
        },
      ),
    ],
  });
  const app = await testApplication(
    [l10n, workbench, files, compare, agents, assistant, example, texts] as never,
    { owner: "alice" },
  );
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const policy = (value: string) =>
    run(SetSetting, { key: `${ASSISTANT}/policy-write`, value, scope: "user" });
  await policy("review");
  const text = async (path: string) =>
    (await run(StatFile, { uri: at(path) })).exists
      ? (await run(ReadFile, { uri: at(path) })).text
      : null;
  const write = (path: string, body: string) => run(WriteFile, { uri: at(path), text: body });
  const waiting = async (thread = "a") => (await run(ListWaiting, { thread })).files;
  const accept = (paths: string[], more: object = {}, thread = "a") =>
    run(DecideCalls, { ids: [], files: { thread, uris: paths.map(at), ...more }, accept: true });
  const discard = (paths: string[], thread = "a") =>
    run(DecideCalls, { ids: [], files: { thread, uris: paths.map(at) }, accept: false });
  /** Runs `task` once, where a checkpoint is made. */
  const during = (task: () => Promise<unknown>) => (hook = task);
  return { app, run, policy, text, write, waiting, accept, discard, during };
}

test("files wait in their conversation's draft; accepted by file they are written, and the agent is told", async () => {
  const { app, run, text, write, waiting, accept, discard } = await setUp();
  await write("a.md", "one");
  await write("dir/b.md", "two");
  const { mode } = await run(Turn, {
    write: { "a.md": "ONE", "c d.md": "new", "e.md": "no" },
    remove: ["dir"],
  });
  expect(mode).toBe(DRAFT_MODE);
  app.sleep();
  expect(await waiting()).toMatchObject([
    { uri: at("a.md"), change: "changed" },
    { uri: at("c d.md"), change: "new" },
    { uri: at("dir/b.md"), change: "deleted" },
    { uri: at("e.md"), change: "new" },
  ]);
  // in this conversation alone
  const paths = ["a.md", "c d.md", "dir/b.md"];
  expect((await run(Turn, { read: paths })).seen).toEqual({
    "a.md": "ONE",
    "c d.md": "new",
    "dir/b.md": null,
  });
  expect((await run(Turn, { read: paths, thread: "b" })).seen["a.md"]).toBe("one");
  // a plan of it reads the draft too, and adds nothing to it
  const plan = await run(Turn, { read: paths, plan: true });
  expect(plan.seen["a.md"]).toBe("ONE");
  expect(plan.told).toContain("waits in a draft of this conversation");
  await expect(run(Turn, { write: { "a.md": "plan" }, plan: true })).rejects.toThrow();
  await expect(run(Turn, { remove: ["a.md"], plan: true })).rejects.toThrow();
  expect([await text("a.md"), await text("c d.md"), await text("dir/b.md")]).toEqual([
    "one",
    null,
    "two",
  ]);
  expect(await waiting("b")).toEqual([]);

  expect((await accept(paths)).files).toEqual([
    { uri: at("dir/b.md") },
    { uri: at("a.md") },
    { uri: at("c d.md") },
  ]);
  expect([await text("a.md"), await text("c d.md"), await text("dir/b.md")]).toEqual([
    "ONE",
    "new",
    null,
  ]);
  // the folder went with what was in it
  expect((await run(StatFile, { uri: at("dir") })).exists).toBe(false);
  expect(await waiting()).toMatchObject([{ uri: at("e.md") }]);
  await discard(["e.md"]);
  expect(await waiting()).toEqual([]);
  const { told } = await run(Turn, {});
  expect(told).toContain('accepted by the person, written: "/notes/a.md", "/notes/c d.md"');
  expect(told).toContain(
    'discarded by the person: they are as they were before you changed them: "/notes/e.md"',
  );
  expect((await run(Turn, {})).told).not.toContain("/notes/a.md");
});

test("a file somebody changed since is named, and written only when they say so", async () => {
  const { run, text, write, waiting, accept } = await setUp();
  await write("a.md", "one");
  await write("b.md", "one");
  await run(Turn, { write: { "a.md": "agent", "b.md": "agent", "new.md": "agent" } });
  await write("a.md", "mine");
  await write("new.md", "mine");
  const all = ["a.md", "b.md", "new.md"];
  expect(await accept(all)).toEqual({ decided: [], since: [at("a.md"), at("new.md")] });
  // nothing was done
  expect(await text("b.md")).toBe("one");
  expect(await waiting()).toHaveLength(3);
  expect((await accept(all, { over: [at("a.md"), at("new.md")] })).files).toHaveLength(3);
  expect([await text("a.md"), await text("new.md")]).toEqual(["agent", "agent"]);
  // changed to the same: no question
  await run(Turn, { write: { "a.md": "both" } });
  await write("a.md", "both");
  expect((await accept(["a.md"])).files).toEqual([{ uri: at("a.md") }]);
});

test("the path rules hold when a file is accepted; it stays, with why", async () => {
  const { app, run, text, write, waiting, accept, policy } = await setUp();
  await write("a.md", "one");
  await write("b.md", "one");
  await run(Turn, { write: { "a.md": "agent", "b.md": "agent" } });
  await app.call("setRules", [{ path: at("a.md"), mode: "read", agent: true }]);
  const { files: decided } = await accept(["a.md", "b.md"]);
  expect(decided).toEqual([{ uri: at("a.md"), failed: expect.any(String) }, { uri: at("b.md") }]);
  expect([await text("a.md"), await text("b.md")]).toEqual(["one", "agent"]);
  expect(await waiting()).toMatchObject([{ uri: at("a.md"), failed: expect.any(String) }]);
  await policy("block");
  expect((await accept(["a.md"])).files).toMatchObject([
    { failed: expect.stringMatching(/blocks/) },
  ]);
});

test("a file of a draft is compared with the one there is, for its member alone", async () => {
  const { app, run, write } = await setUp();
  await write("a.md", "one");
  await run(Turn, { write: { "a.md": "agent" } });
  const side = { uri: at("a.md"), source: ASSISTANT, version: "a" };
  expect(await run(ReadSide, { side })).toMatchObject({ text: "agent" });
  // no agent, of another conversation or of this one
  expect(await run(AsAgent, { side })).toEqual({ kind: "absent" });
  await app.call("share", "bob", "write");
  expect(await app.runAs("bob", ReadSide, { side })).toEqual({ kind: "absent" });
  expect(((await app.runAs("bob", ListWaiting, {})) as Json).files).toEqual([]);
});

test("a file in place of a folder is shown, and waits for its own yes", async () => {
  const { run, text, write, waiting, accept } = await setUp();
  await write("dir/b.md", "two");
  await run(Turn, { remove: ["dir"] });
  await run(Turn, { write: { dir: "a file" } });
  expect(await waiting()).toMatchObject([
    { uri: at("dir"), change: "new" },
    { uri: at("dir/b.md"), change: "deleted" },
  ]);
  // it can't take the place of a folder with files in it
  expect((await accept(["dir"])).files).toMatchObject([
    { uri: at("dir"), failed: expect.stringContaining("a folder with files in it") },
  ]);
  expect((await accept(["dir/b.md"])).files).toEqual([{ uri: at("dir/b.md") }]);
  expect(await waiting()).toMatchObject([{ uri: at("dir") }]);
  await accept(["dir"]);
  expect(await text("dir")).toBe("a file");
});

test("a file the agent changed again after it was shown is not written before it is seen", async () => {
  const { run, text, write, waiting, accept } = await setUp();
  await write("a.md", "one");
  await run(Turn, { write: { "a.md": "seen", "b.md": "b" } });
  const shown = Math.max(...(await waiting()).map((f: Json) => f.at));
  await new Promise((r) => setTimeout(r, 2));
  await run(Turn, { write: { "a.md": "not seen" } });
  const { files } = await accept(["a.md", "b.md"], { shown });
  expect(files).toEqual([{ uri: at("a.md"), failed: expect.stringContaining("look at it again") }]);
  expect([await text("a.md"), await text("b.md")]).toEqual(["one", null]);
  const again = await waiting();
  expect(again).toMatchObject([{ failed: expect.stringContaining("look at it again") }, {}]);
  await accept(["a.md", "b.md"], { shown: Math.max(...again.map((f: Json) => f.at)) });
  expect([await text("a.md"), await text("b.md")]).toEqual(["not seen", "b"]);
});

test("two conversations' drafts of one file accepted at once: one is written, the other asked about", async () => {
  const { run, text, write, accept } = await setUp();
  await write("a.md", "one");
  await run(Turn, { write: { "a.md": "from a" } });
  await run(Turn, { write: { "a.md": "from b" }, thread: "b" });
  const answers = await Promise.all([accept(["a.md"]), accept(["a.md"], {}, "b")]);
  // whichever arrives first
  const first = answers[0]?.files ? 0 : 1;
  expect(answers[first]?.files).toEqual([{ uri: at("a.md") }]);
  expect(answers[1 - first]).toEqual({ decided: [], since: [at("a.md")] });
  expect(await text("a.md")).toBe(["from a", "from b"][first]);
});

test("a file somebody saves while the checkpoint is made is not replaced", async () => {
  const { run, text, write, waiting, accept, during } = await setUp();
  await write("a.md", "one");
  await run(Turn, { write: { "a.md": "agent" } });
  during(() => write("a.md", "mine"));
  expect((await accept(["a.md"])).files).toMatchObject([
    { failed: expect.stringContaining("changed this file just now") },
  ]);
  expect(await text("a.md")).toBe("mine");
  expect(await waiting()).toMatchObject([{ uri: at("a.md") }]);
});

test("what the agent writes while the checkpoint is made is not written: it was not looked at", async () => {
  const { run, text, write, waiting, accept, during } = await setUp();
  await write("a.md", "one");
  await run(Turn, { write: { "a.md": "looked at" } });
  during(() => run(Turn, { write: { "a.md": "not looked at" } }));
  expect((await accept(["a.md"])).files).toMatchObject([
    { failed: expect.stringContaining("changed it again") },
  ]);
  expect(await text("a.md")).toBe("one");
  await accept(["a.md"]);
  expect([await text("a.md"), await waiting()]).toEqual(["not looked at", []]);
});
