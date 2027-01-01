// `EditFile` (statewalker/statewalker-root#1174, statewalker/statewalker-platform#391): exact texts
// replaced, the rest left byte for byte; nothing written when one of them can't be.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { command, defineFragment } from "@statewalker/core.sdk";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { declare, s } from "@statewalker/core.sdk/schema";
import { CallPreview } from "@statewalker/system.workbench/api";
import { NodeFilesApi } from "@statewalker/webrun-files-node";
import { expect, test } from "vitest";
import { EditFile, ReadFile, WriteFile } from "../src/api.js";
import { tempDir, testRuntime } from "./app.js";

const uri = "resource://notes/a.ts";
const base64 = (text: string) => Buffer.from(text).toString("base64");

async function file(text: string) {
  const s = await testRuntime();
  await s.run(WriteFile, { uri, base64: base64(text) });
  const bytes = async () =>
    Buffer.from(
      (await s.run(ReadFile, { uri, encoding: "base64" })).base64 ?? "",
      "base64",
    ).toString();
  return {
    ...s,
    bytes,
    edit: (...edits: object[]) => s.run(EditFile, { uri, edits: edits as never }),
  };
}

test("exact texts are replaced in their order, and the rest stays byte for byte", async () => {
  const { edit, bytes } = await file("\uFEFFconst a = 1;\r\nconst b = a;\r\n\t// é a \r\n");
  expect(await edit({ old: "= 1", new: "= $& 2" }, { old: "$& 2", new: "3" })).toMatchObject({
    uri,
    replaced: 2,
  });
  expect(await bytes()).toBe("\uFEFFconst a = 3;\r\nconst b = a;\r\n\t// é a \r\n");
  expect(await edit({ old: "const ", new: "let ", all: true })).toMatchObject({ replaced: 2 });
  expect(await edit({ old: "\r\n\t// é a ", new: "" })).toMatchObject({ replaced: 1 });
  expect(await bytes()).toBe("\uFEFFlet a = 3;\r\nlet b = a;\r\n");
});

test("edits of one file made at once are all kept", async () => {
  const { edit, bytes } = await file("one two");
  await Promise.all([edit({ old: "one", new: "1" }), edit({ old: "two", new: "2" })]);
  expect(await bytes()).toBe("1 2");
});

test("edits made at once are kept however the file's address is written", async () => {
  const { run } = await testRuntime();
  const spaced = "resource://notes/a%20b.ts";
  await run(WriteFile, { uri: spaced, base64: base64("one two") });
  await Promise.all([
    run(EditFile, { uri: spaced, edits: [{ old: "one", new: "1" }] }),
    run(EditFile, { uri: "resource://notes/a b.ts", edits: [{ old: "two", new: "2" }] }),
  ]);
  expect((await run(ReadFile, { uri: spaced })).text).toBe("1 2");
});

test("a change made outside the runtime is kept, also after the file was looked at", async () => {
  const root = tempDir();
  const at = join(root, "a.ts");
  writeFileSync(at, "one two\n");
  const { run } = await testRuntime({
    mounts: [{ name: "disk", files: { backend: "unwatched", root } }],
  });
  const edit = (old: string) =>
    run(EditFile, { uri: "resource://disk/a.ts", edits: [{ old, new: "1" }] });
  await expect(edit("three")).rejects.toThrow("does not hold the text");
  writeFileSync(at, "one two\nwritten by the user\n");
  await edit("one");
  expect(readFileSync(at, "utf8")).toBe("1 two\nwritten by the user\n");
});

test("a change that comes while the edit is made is not written over", async () => {
  const root = tempDir();
  const at = join(root, "a.ts");
  writeFileSync(at, "one\n");
  let changes = false;
  registerFilesBackend("changing", () => {
    const files = new NodeFilesApi({ rootDir: root });
    const read = files.read.bind(files);
    files.read = async function* (...args) {
      yield* read(...args);
      if (changes) writeFileSync(at, "one\nwritten by the user\n");
    };
    return files;
  });
  const { run } = await testRuntime({ mounts: [{ name: "disk", files: { backend: "changing" } }] });
  changes = true;
  await expect(
    run(EditFile, { uri: "resource://disk/a.ts", edits: [{ old: "one", new: "1" }] }),
  ).rejects.toThrow("changed by someone else meanwhile");
  expect(readFileSync(at, "utf8")).toBe("one\nwritten by the user\n");
});

test("nothing is written when a text is not there, or is there twice, or the file is no text", async () => {
  const { edit, bytes, run } = await file("one two two");
  await expect(edit({ old: "one", new: "1" }, { old: "three", new: "3" })).rejects.toThrow(
    "does not hold the text of edit 2",
  );
  await expect(edit({ old: "one", new: "1" }, { old: "two", new: "2" })).rejects.toThrow("2 times");
  await expect(edit({ old: "", new: "x" })).rejects.toThrow();
  expect(await bytes()).toBe("one two two");
  await run(WriteFile, { uri, base64: Buffer.from([0xff, 0xfe, 0x41]).toString("base64") });
  await expect(edit({ old: "A", new: "B" })).rejects.toThrow("not a text");
  await expect(
    run(EditFile, { uri: "resource://notes/none.ts", edits: [{ old: "a", new: "b" }] }),
  ).rejects.toThrow();
});

test("an agent edits only where it may write", async () => {
  const { request, api, h, bytes } = await file("one");
  const { asAgent } = await import("@statewalker/core.sdk/access/tokens");
  await api("setRules", [{ path: uri, mode: "read", agent: true }]);
  const agent = asAgent(await h.login("alice"), "a");
  const r = await request(EditFile, { uri, edits: [{ old: "one", new: "two" }] }, agent);
  expect(r.status).toBe(403);
  expect(await bytes()).toBe("one");
});

test("an approval shows the lines before and after, and nobody is asked about what would fail", async () => {
  const Shown = declare("test.probe").command("shown", {
    title: "Shown",
    input: { old: s.string() },
    output: s.object({ changes: s.string() }),
  });
  const probe = defineFragment({
    id: "test.probe",
    contributes: [
      command(Shown, async ({ workspace, caller }, { old }) => {
        const [preview] = workspace.registry
          .match(workspace, CallPreview.id)
          // biome-ignore lint/suspicious/noExplicitAny: an adapter as its provider makes it
          .map((p) => p.create(workspace) as any)
          .filter((p) => p.command === EditFile.id);
        const edits = [{ old, new: "b = 3", all: true }];
        return { changes: await preview.changes({ uri, edits }, { caller }) };
      }),
    ],
  });
  const t = await testRuntime({ fragments: [probe] });
  await t.run(WriteFile, { uri, text: "a = 1\nb = 2\nb = 2\n" });
  expect((await t.run(Shown, { old: "b = 2" })).changes).toBe(
    `${uri}\n\nLine 2, and wherever else it is (2 places)\n- b = 2\n+ b = 3`,
  );
  await expect(t.run(Shown, { old: "c" })).rejects.toThrow();
  expect((await t.run(ReadFile, { uri })).text).toBe("a = 1\nb = 2\nb = 2\n");
});

test("an approval of a file written whole shows the lines that change, not the text", async () => {
  const Shown = declare("test.probe").command("shown", {
    title: "Shown",
    input: { uri: s.string(), text: s.string() },
    output: s.object({ changes: s.string() }),
  });
  const probe = defineFragment({
    id: "test.probe",
    contributes: [
      command(Shown, async ({ workspace, caller }, args) => {
        const [preview] = workspace.registry
          .match(workspace, CallPreview.id)
          // biome-ignore lint/suspicious/noExplicitAny: an adapter as its provider makes it
          .map((p) => p.create(workspace) as any)
          .filter((p) => p.command === WriteFile.id);
        return { changes: await preview.changes(args, { caller }) };
      }),
    ],
  });
  const t = await testRuntime({ fragments: [probe] });
  const shown = async (text: string, at = uri) => (await t.run(Shown, { uri: at, text })).changes;
  await t.run(WriteFile, { uri, text: "# Diary\n\nMonday\nTuesday\nFriday\n" });
  expect(await shown("# Diary\n\nMonday\nWednesday\nFriday\nSunday\n")).toBe(
    `${uri}\n\nReplaces the file\n\nLine 4\n- Tuesday\n+ Wednesday\n\nLine 6\n+ Sunday`,
  );
  expect(await shown("# Diary\n")).toContain("- Monday\n- Tuesday\n- Friday");
  expect(await shown("# Diary\n\nMonday\nTuesday\nFriday\n")).toContain("stays as it is");
  expect(await shown("Hello", "resource://notes/new.md")).toBe(
    "resource://notes/new.md\n\nMakes a new file\n\nIts text\n+ Hello",
  );
});
