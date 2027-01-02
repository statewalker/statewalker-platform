// Names, deletes and transfers as a person meets them (statewalker/statewalker-platform#900): a name
// that can't be used is asked again with its reason, a delete says what goes, several files are asked
// about once, one that fails leaves the others, and a file is replaced only by a complete copy; and a
// file nothing can show says so. The page is played here, over its real connection.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { AgentGate, defineFragment, provide } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  CopyTo,
  Delete,
  DeleteForGood,
  ListFiles,
  Mount,
  MoveTo,
  NewFile,
  OpenResource,
  ReadFile,
  Rename,
  Upload,
  WriteFile,
} from "../src/api.js";
import { testRuntime } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

const files = await fragmentPackage(new URL("..", import.meta.url));

/** A storage whose files named "broken…" stop in the middle of a read, whose "a/stuck…" don't
 * move and whose "kept…" don't go. */
registerFilesBackend("test-breaking", () => {
  const kept = new MemFilesApi();
  return new Proxy(kept, {
    get(target, key) {
      const own = Reflect.get(target, key, target);
      if (key === "move")
        return async (from: string, to: string) => {
          if (from.includes("a/stuck")) throw new Error("the connection was lost");
          return target.move(from, to);
        };
      if (key === "remove")
        return async (path: string) => {
          if (path.includes("kept")) throw new Error("it is in use");
          return target.remove(path);
        };
      if (key !== "read") return typeof own === "function" ? own.bind(target) : own;
      return (path: string, options?: object) => {
        const read = target.read(path, options);
        if (!path.includes("broken")) return read;
        return (async function* () {
          yield* read;
          throw new Error("the connection was lost");
        })();
      };
    },
  });
});

async function runtime() {
  const app = await testApplication([l10n, workbench, files], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(ShowWorkbench);
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(WORKBENCH_VIEW));
  const view = dialogsView("alice");
  let last = "";
  const dialog = () => tab.model(view)?.dialog ?? tab.model(WORKBENCH_VIEW)?.dialog;
  /** Answers the next dialog; what it said. */
  const answer = async (choice: string, values: object = {}): Promise<Json> => {
    await tab.until(() => dialog() && dialog().id !== last);
    const asked = dialog();
    last = asked.id;
    const at = tab.model(view)?.dialog?.id === asked.id ? view : WORKBENCH_VIEW;
    await tab.act(at, "answer", { id: asked.id, choice, values });
    return asked;
  };
  const said = (): string[] =>
    [WORKBENCH_VIEW, view].flatMap((v) =>
      (tab.model(v)?.notifications ?? []).map((n: Json) => n.message),
    );
  const names = async (uri: string) =>
    (await run(ListFiles, { uri })).entries.map((e: Json) => e.name).sort();
  const text = async (uri: string) => (await run(ReadFile, { uri })).text;
  return { app, run, tab, answer, said, names, text };
}

test("a name that can't be used is asked again: the reason, and what was typed", async () => {
  const { run, answer, names } = await runtime();
  await run(WriteFile, { uri: "resource://notes/a.md", text: "a" });
  await run(WriteFile, { uri: "resource://notes/b.md", text: "b" });
  const renamed = run(Rename, { uri: "resource://notes/a.md" });
  const first = await answer("ok", { name: "x/y.md" });
  expect(first.problem).toBeUndefined();
  // the extension stays unless it is typed over
  expect(first.inputs[0]).toMatchObject({ value: "a.md", select: "stem" });
  const second = await answer("ok", { name: "b.md" });
  expect(second.problem).toContain("/");
  expect(second.inputs[0].value).toBe("x/y.md");
  const third = await answer("ok", { name: "c.md" });
  expect(third.problem).toContain("b.md");
  expect(await renamed).toEqual({ uri: "resource://notes/c.md" });

  // the ending lost is said once
  const bare = run(Rename, { uri: "resource://notes/c.md" });
  await answer("ok", { name: "c" });
  expect((await answer("cancel")).problem).toContain('".md"');
  expect(await bare).toEqual({ cancelled: true });

  const made = run(NewFile, { uri: "resource://notes" });
  await answer("ok", { name: "c.md" });
  expect((await answer("cancel")).problem).toContain("c.md");
  expect(await made).toEqual({ cancelled: true });
  expect(await names("resource://notes")).toEqual(["b.md", "c.md"]);
});

test("a new file is a page, unless the name typed has an ending of its own", async () => {
  const { run, answer, names } = await runtime();
  await run(WriteFile, { uri: "resource://notes/Plan.md", text: "" });
  const page = run(NewFile, { uri: "resource://notes" });
  const asked = await answer("ok", { name: "Plan" });
  expect(asked.inputs[0].value).toBe("Untitled");
  expect(asked.inputs[0].help).toContain(".md");
  // refused by the name it would have
  expect((await answer("ok", { name: "Moving in" })).problem).toContain("Plan.md");
  expect(await page).toEqual({ uri: "resource://notes/Moving in.md" });
  for (const [typed, name] of [
    ["average.ts", "average.ts"],
    ["Makefile", "Makefile"],
    [".gitignore", ".gitignore"],
    ["St. Moritz", "St. Moritz.md"],
    ["Plan 1.2", "Plan 1.2.md"],
  ] as const) {
    const made = run(NewFile, { uri: "resource://notes" });
    await answer("ok", { name: typed });
    await made;
    expect(await names("resource://notes")).toContain(name);
  }
});

test("a delete says what goes in plain words, with what a folder holds", async () => {
  const { run, answer } = await runtime();
  await run(WriteFile, { uri: "resource://notes/my%20trip/a.md", text: "a" });
  await run(WriteFile, { uri: "resource://notes/my%20trip/deep/b.md", text: "b" });
  await run(WriteFile, { uri: "resource://notes/c.md", text: "c" });
  const one = run(Delete, { uri: "resource://notes/c.md" });
  expect((await answer("cancel")).message).toBe(
    "/notes/c.md\n\nDelete moves to the trash: for 30 days it can come back, and still takes up space in its storage. Delete for Good frees the space now, and cannot be undone.",
  );
  await one;
  const two = run(DeleteForGood, {
    uris: ["resource://notes/my%20trip", "resource://notes/c.md"],
  });
  expect((await answer("delete")).message).toBe(
    "/notes/my trip (2 files)\n/notes/c.md\n\nThis cannot be undone.",
  );
  expect((await two).deleted).toHaveLength(2);
});

test("a delete takes a file with its folder once, goes on after one that stays, and asks nothing about a root", async () => {
  const { run, answer, names } = await runtime();
  await run(Mount, { name: "far", backend: "test-breaking" });
  for (const name of ["trip/a.md", "kept.md", "z.md"])
    await run(WriteFile, { uri: `resource://far/${name}`, text: "t" });
  const uris = ["trip", "trip/a.md", "kept.md", "z.md"].map((n) => `resource://far/${n}`);
  const gone = run(DeleteForGood, { uris });
  expect((await answer("delete")).title).toBe("Delete 3 items?");
  expect(await gone).toEqual({
    deleted: ["resource://far/trip", "resource://far/z.md"],
    failed: ["resource://far/kept.md"],
  });
  expect(await names("resource://far")).toEqual(["kept.md"]);
  await expect(
    run(DeleteForGood, { uri: "resource://far/kept.md", confirm: false }),
  ).rejects.toThrow();
  await expect(run(Delete, { uris: ["resource://far", "resource://far/kept.md"] })).rejects.toThrow(
    "root",
  );
});

test("several files are asked about once, and one that fails leaves the others", async () => {
  const { run, answer, said, tab, names, text } = await runtime();
  await run(Mount, { name: "far", backend: "test-breaking" });
  for (const name of ["a.md", "broken.md", "c.md", "d.md"])
    await run(WriteFile, { uri: `resource://far/${name}`, text: `new ${name}` });
  for (const name of ["a.md", "broken.md"])
    await run(WriteFile, { uri: `resource://notes/${name}`, text: `old ${name}` });
  const copied = run(CopyTo, {
    from: ["a.md", "broken.md", "c.md"].map((n) => `resource://far/${n}`),
    to: "resource://notes",
  });
  const asked = await answer("replace");
  expect(asked.message).toContain("a.md, broken.md");
  expect(await copied).toEqual({
    done: ["resource://notes/a.md", "resource://notes/c.md"],
    failed: [{ uri: "resource://far/broken.md", reason: expect.stringContaining("Cannot copy") }],
  });
  expect(await text("resource://notes/a.md")).toBe("new a.md");
  // the one there is kept: only a complete copy takes its place, and nothing is left of a half one
  expect(await text("resource://notes/broken.md")).toBe("old broken.md");
  expect(await names("resource://notes")).toEqual(["a.md", "broken.md", "c.md"]);
  await tab.until(() => said().some((m) => m.includes("broken.md")));

  // alone, its failure is the command's; and a move that fails removes nothing
  await expect(
    run(MoveTo, { from: ["resource://far/broken.md"], to: "resource://notes", onClash: "keep" }),
  ).rejects.toThrow("Cannot copy");
  expect(await names("resource://far")).toContain("broken.md");
});

test("a file nothing can show says so, and is never opened as text", async () => {
  const { run, tab } = await runtime();
  await run(WriteFile, { uri: "resource://notes/plan.dwg", base64: "QUMxMDMyAAAA/v8AAQ==" });
  await run(WriteFile, { uri: "resource://notes/Makefile", text: "all: é\n" });
  const drawing = (await run(OpenResource, { uri: "resource://notes/plan.dwg" })).surfaceId;
  await tab.until(() => tab.model(drawing)?.title);
  expect(tab.model(drawing).message).toContain(".dwg");
  expect(tab.model(drawing).text).toBeUndefined();
  const plain = (await run(OpenResource, { uri: "resource://notes/Makefile" })).surfaceId;
  await tab.until(() => tab.model(plain)?.text);
  expect(tab.model(plain).text).toBe("all: é\n");
});

test("a text too long for an editor says so, and is never an empty editor (#1086)", async () => {
  const { run, tab } = await runtime();
  const opened = async (name: string, text: string) => {
    await run(WriteFile, { uri: `resource://notes/${name}`, text });
    const { surfaceId } = await run(OpenResource, { uri: `resource://notes/${name}` });
    await tab.until(() => tab.model(surfaceId)?.title);
    return tab.model(surfaceId);
  };
  for (const text of ["a line\n".repeat(150_000), "\u0001".repeat(200_000)]) {
    const long = await opened(`log-${text.length}.txt`, text);
    expect(long.message).toBe("This file is too long to open here");
    expect(long.text).toBeUndefined();
    expect(long.labels).toEqual({ download: "Download" });
  }
  const text = "a line\n".repeat(100_000);
  expect((await opened("fits.txt", text)).text).toBe(text);
});

test("moved with Replace, none of them replaces another one, and none is lost", async () => {
  const { run, answer, names, text } = await runtime();
  const at = (path: string) => `resource://notes/${path}`;
  const put = async (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) await run(WriteFile, { uri: at(path), text });
  };
  // two of one name
  await put({ "a/x.md": "from a", "b/x.md": "from b", "c/x.md": "old" });
  await run(MoveTo, { from: [at("a/x.md"), at("b/x.md")], to: at("c"), onClash: "replace" });
  expect(await names(at("c"))).toEqual(["x copy.md", "x.md"]);
  expect([await text(at("c/x.md")), await text(at("c/x%20copy.md"))]).toEqual(["from a", "from b"]);
  // one of them twice, in two spellings; and a file with the folder it is in
  await put({ "d/x.md": "from d", "d/y.md": "y", "e/x.md": "old", "e/y.md": "old" });
  const twice = [at("d/x.md"), at("d/./x.md")];
  expect(await run(MoveTo, { from: twice, to: at("e"), onClash: "replace" })).toEqual({
    done: [at("e/x.md")],
  });
  expect(await text(at("e/x.md"))).toBe("from d");
  await run(MoveTo, { from: [at("d"), at("d/y.md")], to: at("e"), onClash: "replace" });
  expect([await text(at("e/d/y.md")), await text(at("e/y.md"))]).toEqual(["y", "old"]);
  // a folder over the one it is in: not offered, and refused
  await put({ "docs/docs/x.md": "inner", "docs/z.md": "outer" });
  const over = run(MoveTo, { from: [at("docs/docs")], to: "resource://notes" });
  expect((await answer("skip")).choices.map((c: Json) => c.id)).toEqual(["keep", "skip"]);
  await over;
  await expect(
    run(MoveTo, { from: [at("docs/docs")], to: "resource://notes", onClash: "replace" }),
  ).rejects.toThrow("Cannot move");
  expect([await text(at("docs/docs/x.md")), await text(at("docs/z.md"))]).toEqual([
    "inner",
    "outer",
  ]);
});

test("a move that fails puts back the file it was to replace", async () => {
  const { run, names, text } = await runtime();
  await run(Mount, { name: "far", backend: "test-breaking" });
  await run(WriteFile, { uri: "resource://far/a/stuck.md", text: "new" });
  await run(WriteFile, { uri: "resource://far/stuck.md", text: "old" });
  await expect(
    run(MoveTo, {
      from: ["resource://far/a/stuck.md"],
      to: "resource://far",
      onClash: "replace",
    }),
  ).rejects.toThrow();
  expect(await names("resource://far")).toEqual(["a", "stuck.md"]);
  expect(await text("resource://far/stuck.md")).toBe("old");
  expect(await text("resource://far/a/stuck.md")).toBe("new");
});

/** What `move` does there for a name: undefined for the storage's own. */
let moves: ((kept: MemFilesApi, from: string, to: string) => Promise<boolean>) | undefined;
/** A storage that tells no upper case from lower, as many disks do. */
registerFilesBackend("test-no-case", () => {
  const kept = new MemFilesApi();
  return new Proxy(kept, {
    get(target, key) {
      const own = Reflect.get(target, key, target);
      if (typeof own !== "function") return own;
      return (...args: unknown[]) => {
        const lower = args.map((a) => (typeof a === "string" ? a.toLowerCase() : a));
        if (key === "move" && moves && String(lower[0]).includes("/in/"))
          return moves(target, String(lower[0]), String(lower[1]));
        return own.apply(target, lower);
      };
    },
  });
});

/** A policy that asks about agents' calls, and passes them all. */
const policy = defineFragment({
  id: "test.policy",
  contributes: [
    provide(AgentGate, { level: "workspace", create: () => ({ pass: async () => {} }) }),
  ],
});

/** An owner and their agent, who may write what `writes` says and only read the rest. */
async function agentOf(writes: string[], reads: string[] = []) {
  moves = undefined;
  const h = await testRuntime({
    mounts: [{ name: "far", files: { backend: "test-no-case" } }],
    fragments: [policy],
  });
  const alice = await h.h.login("alice");
  const run = h.run as (command: { id: string }, args: object, token?: string) => Promise<Json>;
  const at = (path: string) => `resource://far/${path}`;
  const put = async (given: Record<string, string>) => {
    for (const [path, text] of Object.entries(given)) await run(WriteFile, { uri: at(path), text });
    await h.api("setRules", [
      { path: "resource://far", mode: "read", agent: true },
      ...writes.map((path) => ({ path: at(path), mode: "write", agent: true })),
      ...reads.map((path) => ({ path: at(path), mode: "read", agent: true })),
    ]);
  };
  const text = async (path: string) => (await run(ReadFile, { uri: at(path) })).text;
  const names = async (path = "") =>
    (await run(ListFiles, { uri: at(path) })).entries.map((e: Json) => e.name).sort();
  return { run, agent: asAgent(alice, "a"), at, put, text, names };
}

test("a folder is never put over the one it is in, whatever the case of its name", async () => {
  for (const command of [MoveTo, CopyTo]) {
    const { run, agent, at, put, text } = await agentOf(["docs", "Docs"]);
    await put({ "Docs/docs/x.md": "inner", "Docs/z.md": "outer" });
    for (const token of [undefined, agent])
      await expect(
        run(command, { from: [at("Docs/docs")], to: at(""), onClash: "replace" }, token),
      ).rejects.toThrow("Cannot");
    expect([await text("docs/docs/x.md"), await text("docs/z.md")]).toEqual(["inner", "outer"]);
  }
});

test("where only the file itself may be written, one replaced comes back when it fails", async () => {
  for (const command of [MoveTo, CopyTo]) {
    const { run, agent, at, put, text, names } = await agentOf(["x.md", "in"]);
    await put({ "in/x.md": "new", "x.md": "old" });
    const args = { from: [at("in/x.md")], to: at(""), onClash: "replace" };
    if (command === MoveTo) {
      moves = async () => {
        throw new Error("the connection was lost");
      };
      await expect(run(command, args, agent)).rejects.toThrow("Cannot move");
      expect([await text("x.md"), await text("in/x.md")]).toEqual(["old", "new"]);
      expect(await names()).toEqual(["in", "x.md"]);
      moves = undefined;
    }
    expect(await run(command, args, agent)).toEqual({ done: [at("x.md")] });
    expect(await text("x.md")).toBe("new");
    expect(await names()).toEqual(["in", "x.md"]);
  }
});

test("a move that stops in the middle loses neither the new files nor the old", async () => {
  const { run, at, put, text, names } = await agentOf([]);
  await put({ "in/docs/a.md": "new a", "in/docs/b.md": "new b", "docs/a.md": "old a" });
  // as on S3: everything is copied, then what was copied goes, one by one
  moves = async (kept, from, to) => {
    await kept.copy(from, to);
    await kept.remove(`${from}/a.md`);
    throw new Error("b.md could not be removed");
  };
  await expect(
    run(MoveTo, { from: [at("in/docs")], to: at(""), onClash: "replace" }),
  ).rejects.toThrow("Cannot move");
  expect(await names()).toEqual(["docs", "docs copy", "in"]);
  expect([await text("docs/a.md"), await text("docs/b.md")]).toEqual(["new a", "new b"]);
  expect(await text("docs%20copy/a.md")).toBe("old a");
});

test("a folder brings nothing to a place the caller may not write", async () => {
  for (const command of [MoveTo, CopyTo])
    for (const there of [{}, { "docs/a.md": "old" }] as Record<string, string>[]) {
      const { run, agent, at, put, text, names } = await agentOf(
        ["docs", "in"],
        ["docs/my locked"],
      );
      await put({ "in/docs/a.md": "new", "in/docs/my%20locked/x.md": "new", ...there });
      await expect(
        run(command, { from: [at("in/docs")], to: at(""), onClash: "replace" }, agent),
      ).rejects.toThrow("may not write");
      expect(await names()).toEqual("docs/a.md" in there ? ["docs", "in"] : ["in"]);
      expect(await text("in/docs/my%20locked/x.md")).toBe("new");
    }
});

test("an upload with several names taken can be answered file by file", async () => {
  const { run, answer, names } = await runtime();
  for (const name of ["a.md", "b.md", "c.md"])
    await run(WriteFile, { uri: `resource://notes/${name}`, text: "old" });
  const files = ["a.md", "b.md", "c.md"].map((path) => ({ name: path, base64: btoa("new") }));
  const sent = run(Upload, { uri: "resource://notes", files });
  expect((await answer("each")).choices.map((c: Json) => c.id)).toContain("each");
  const asked = await answer("ok", { "file-0": "replace", "file-1": "keep", "file-2": "skip" });
  expect(asked.inputs.map((i: Json) => i.label)).toEqual(["a.md", "b.md", "c.md"]);
  await sent;
  expect(await names("resource://notes")).toEqual(["a.md", "b copy.md", "b.md", "c.md"]);
  const text = async (name: string) =>
    (await run(ReadFile, { uri: `resource://notes/${name}` })).text;
  expect([await text("a.md"), await text("b.md"), await text("c.md")]).toEqual([
    "new",
    "old",
    "old",
  ]);

  const one = run(Upload, { uri: "resource://notes", files: files.slice(0, 1) });
  expect((await answer("cancel")).choices.map((c: Json) => c.id)).not.toContain("each");
  await one;
});
