// The quick notes as files (src/quick.ts), on the test application with the files fragment: each a
// Markdown file of the notes folder, read as the caller; those kept before there was a project
// become files; whoever changes a file changes the list.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import files from "@statewalker/system.files";
import {
  Delete,
  ListFiles,
  ListTrash,
  Mount,
  ReadFile,
  RestoreFromTrash,
  Unmount,
  WriteFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AddNote,
  ID,
  ListNotes,
  NewNote,
  notesViewOf,
  RemoveNote,
  RestoreNote,
  ShowNotes,
} from "../src/api.js";
import { nameFor } from "../src/quick.js";

const notes = await fragmentPackage(new URL("..", import.meta.url));
// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const at = (path: string) => `resource://notes/${path}`;

async function withFiles() {
  const app = await testApplication([l10n, workbench, withServer(files, filesServer), notes], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const texts = async () => (await run(ListNotes)).notes.map((n: Json) => n.text);
  const names = async (uri = at("Quick notes")) =>
    (await run(ListFiles, { uri })).entries.map((e: Json) => e.name).sort();
  return { app, run, texts, names };
}

test("a note is a Markdown file named after its first line; one alike has a name of its own", async () => {
  const { app, run, texts, names } = await withFiles();
  expect(await texts()).toEqual([]);
  const bread = await run(AddNote, { text: " buy bread \n\nand milk" });
  expect(bread).toMatchObject({
    id: at("Quick notes/buy bread.md"),
    text: "buy bread \n\nand milk",
  });
  expect((await run(ReadFile, { uri: bread.id })).text).toBe("buy bread \n\nand milk\n");
  // at once: neither writes over the other
  await Promise.all([run(AddNote, { text: "buy bread" }), run(NewNote, { text: "buy bread" })]);
  expect(await names()).toEqual(["buy bread 2.md", "buy bread 3.md", "buy bread.md"]);
  await run(AddNote, { text: "apples" });
  // the first stays the first when it is changed, and across a sleep
  await run(WriteFile, { uri: bread.id, text: "changed\n" });
  app.sleep();
  expect(await texts()).toEqual(["changed", "buy bread", "buy bread", "apples"]);
  expect(await run(RemoveNote, { id: bread.id, confirm: false })).toEqual({ id: bread.id });
  expect(await names()).toEqual(["apples.md", "buy bread 2.md", "buy bread 3.md"]);
  // a file as any other: the trash has it (statewalker-platform#1165), and gives it back
  const { entries: items } = await run(ListTrash);
  expect(items).toMatchObject([{ uri: bread.id }]);
  await run(RestoreFromTrash, { refs: [items[0].ref] });
  expect(await texts()).toEqual(["changed", "buy bread", "buy bread", "apples"]);
  await run(RemoveNote, { id: bread.id, confirm: false });
  // put back: its own file, in its place in the order
  await run(RestoreNote, { id: bread.id, text: "changed", at: bread.at });
  expect(await texts()).toEqual(["changed", "buy bread", "buy bread", "apples"]);
  expect(await names()).toContain("buy bread.md");
  // its name taken meanwhile: another, and nothing is written over
  await run(RemoveNote, { id: bread.id, confirm: false });
  await run(AddNote, { text: "buy bread" });
  const back = await run(RestoreNote, { id: bread.id, text: "changed", at: bread.at });
  expect(back.id).toBe(at("Quick notes/changed.md"));
  expect(await texts()).toEqual(["changed", "buy bread", "buy bread", "apples", "buy bread"]);
  await run(RemoveNote, { id: back.id, confirm: false });
  await run(RemoveNote, { id: bread.id, confirm: false });
  // only a note of the folder is removed
  await run(WriteFile, { uri: at("other.md"), text: "mine\n" });
  for (const id of [bread.id, at("other.md"), at("Quick notes/../other.md"), "n1"])
    await expect(run(RemoveNote, { id, confirm: false }), id).rejects.toMatchObject({
      code: "not-found",
    });
  expect((await run(ReadFile, { uri: at("other.md") })).text).toBe("mine\n");
});

test("notes kept before there was a project become files, once, with their order", async () => {
  const { run, texts, names } = await withFiles();
  await run(Unmount, { name: "notes", confirm: false });
  const first = await run(AddNote, { text: "first" });
  await run(AddNote, { text: "second" });
  expect(first.id).toBe("n1");
  await run(Mount, { name: "notes", backend: "sqlite" });
  // two readers at once turn them over once
  const [list] = await Promise.all([run(ListNotes), run(ListNotes)]);
  expect(list.notes.map((n: Json) => n.id)).toEqual([
    at("Quick notes/first.md"),
    at("Quick notes/second.md"),
  ]);
  expect(list.notes[0].at).toBe(first.at);
  expect(await names()).toEqual(["first.md", "second.md"]);
  // removed, a note does not come back
  await run(RemoveNote, { id: at("Quick notes/first.md"), confirm: false });
  expect(await texts()).toEqual(["second"]);
});

test("notes stay where they last: not in a project kept in memory", async () => {
  const { run, texts } = await withFiles();
  await run(Unmount, { name: "notes", confirm: false });
  await run(AddNote, { text: "precious" });
  await run(Mount, { name: "tmp", backend: "memory" });
  expect((await run(ListNotes)).notes[0].id).toBe("n1");
  await run(AddNote, { text: "more" });
  await run(Unmount, { name: "tmp", confirm: false });
  expect(await texts()).toEqual(["precious", "more"]);
});

test("every note kept becomes a file of its own, alike or many", async () => {
  const { run, texts } = await withFiles();
  await run(Unmount, { name: "notes", confirm: false });
  for (const text of ["milk", "milk", ...Array.from({ length: 300 }, (_, n) => `note ${n}`)])
    await run(AddNote, { text });
  const before = (await run(ListNotes)).notes.map(({ text, at }: Json) => ({ text, at }));
  await run(Mount, { name: "notes", backend: "sqlite" });
  const after = (await run(ListNotes)).notes.map(({ text, at }: Json) => ({ text, at }));
  expect(after).toEqual(before);
  expect(await texts()).toHaveLength(302);
}, 120_000);

test("past the limit the newest notes are listed", async () => {
  const { run, texts } = await withFiles();
  const write = (n: number) =>
    run(WriteFile, { uri: at(`Quick notes/a${String(n).padStart(3, "0")}.md`), text: `${n}\n` });
  for (let n = 0; n < 500; n += 50)
    await Promise.all(Array.from({ length: 50 }, (_, i) => write(n + i)));
  await run(AddNote, { text: "zebra" });
  const listed = await texts();
  expect(listed).toHaveLength(500);
  expect(listed.at(-1)).toBe("zebra");
}, 120_000);

test("the folder is a setting; a member sees and lists only the files they may read", async () => {
  const { app, run } = await withFiles();
  await run(AddNote, { text: "old place" });
  await run(SetSetting, { key: `${ID}/notes-folder`, value: "Team/Inbox", scope: "workspace" });
  await run(AddNote, { text: "for all" });
  await run(AddNote, { text: "secret" });
  const { notes: hers } = await run(ListNotes);
  expect(hers.map((n: Json) => n.id)).toEqual([
    at("Team/Inbox/for all.md"),
    at("Team/Inbox/secret.md"),
  ]);
  await app.call("share", "bob", "write");
  await app.call("setRules", [{ path: at("Team/Inbox/secret.md"), mode: "hidden", who: "bob" }]);
  const his = (await app.runAs("bob", ListNotes)) as Json;
  expect(his.notes.map((n: Json) => n.text)).toEqual(["for all"]);
  await expect(
    app.runAs("bob", RemoveNote, { id: at("Team/Inbox/secret.md"), confirm: false }),
  ).rejects.toMatchObject({ code: "not-found" });
  // … and so does his view, which loads as the runtime
  const tab = new Subscriber("bob", await app.connect("bob"));
  await app.runAs("bob", ShowNotes);
  await tab.until(() => tab.model(notesViewOf("bob"))?.notes?.length);
  expect(tab.model(notesViewOf("bob")).notes.map((n: Json) => n.text)).toEqual(["for all"]);
});

test("the view follows the files, whoever changes them, and opens one", async () => {
  const { app, run } = await withFiles();
  const tab = new Subscriber("alice", await app.connect("alice"));
  const { surfaceId } = await run(ShowNotes);
  const shown = () => (tab.model(surfaceId)?.notes ?? []).map((n: Json) => n.text);
  await tab.until(() => tab.model(surfaceId)?.empty === "No notes yet");
  await run(WriteFile, { uri: at("Quick notes/plan.md"), text: "# Plan\n" });
  await tab.until(() => shown()[0] === "Plan");
  await run(WriteFile, { uri: at("Quick notes/plan.md"), text: "# Plan B\n" });
  await tab.until(() => shown()[0] === "Plan B");
  await tab.act(surfaceId, "open", { id: at("Quick notes/plan.md") });
  await tab.until(() => tab.surfaces().includes(`editor:${at("Quick notes/plan.md")}`));
  await run(Delete, { uri: at("Quick notes/plan.md"), confirm: false });
  await tab.until(() => shown().length === 0);
});

test("a note's file name is its first words, as every storage takes them", () => {
  for (const [text, name] of [
    ["# Plan: roof/slate?\nmore", "Plan roof slate"],
    ["\n\n- [ ] call Ada", "call Ada"],
    ["../../etc/passwd", "etc passwd"],
    ["...", "Note"],
    [".hidden", "hidden"],
    ["Écrire à Zoé…", "Écrire à Zoé…"],
    [`${"a".repeat(80)} b`, "a".repeat(60)],
  ] as const)
    expect(nameFor(text), text).toBe(name);
});
