// Names, deletes and transfers as a person meets them (statewalker/statewalker-platform#900): a name
// that can't be used is asked again with its reason, a delete says what goes, several files are asked
// about once, one that fails leaves the others, and a file is replaced only by a complete copy; and a
// file nothing can show says so. The page is played here, over its real connection.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  CopyTo,
  Delete,
  ListFiles,
  Mount,
  MoveTo,
  NewFile,
  OpenResource,
  ReadFile,
  Rename,
  WriteFile,
} from "../src/api.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

const files = await fragmentPackage(new URL("..", import.meta.url));

/** A storage whose files named "broken…" stop in the middle of a read. */
registerFilesBackend("test-breaking", () => {
  const kept = new MemFilesApi();
  return new Proxy(kept, {
    get(target, key) {
      const own = Reflect.get(target, key, target);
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

  const made = run(NewFile, { uri: "resource://notes" });
  await answer("ok", { name: "c.md" });
  expect((await answer("cancel")).problem).toContain("c.md");
  expect(await made).toEqual({ cancelled: true });
  expect(await names("resource://notes")).toEqual(["b.md", "c.md"]);
});

test("a delete says what goes in plain words, with what a folder holds", async () => {
  const { run, answer } = await runtime();
  await run(WriteFile, { uri: "resource://notes/my%20trip/a.md", text: "a" });
  await run(WriteFile, { uri: "resource://notes/my%20trip/deep/b.md", text: "b" });
  await run(WriteFile, { uri: "resource://notes/c.md", text: "c" });
  const one = run(Delete, { uri: "resource://notes/c.md" });
  expect((await answer("cancel")).message).toBe("/notes/c.md\n\nThis cannot be undone.");
  await one;
  const two = run(Delete, { uris: ["resource://notes/my%20trip", "resource://notes/c.md"] });
  expect((await answer("delete")).message).toBe(
    "/notes/my trip (2 files)\n/notes/c.md\n\nThis cannot be undone.",
  );
  expect((await two).deleted).toHaveLength(2);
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
