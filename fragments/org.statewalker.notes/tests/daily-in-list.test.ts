// The notes of each day are notes as the quick ones (statewalker-platform#982): in the list and
// what is exported from it, removed and put back in their own folder.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import files from "@statewalker/system.files";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AddNote,
  CopyNote,
  DailyNote,
  ID,
  ListNotes,
  NewNote,
  RemoveNote,
  RestoreNote,
} from "../src/api.js";

const notes = await fragmentPackage(new URL("..", import.meta.url));
// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const at = (path: string) => `resource://notes/${path}`;

test("the notes of the days are listed with the quick ones, removed and put back", async () => {
  const app = await testApplication([l10n, workbench, withServer(files, filesServer), notes], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const ids = async () => (await run(ListNotes)).notes.map((n: Json) => n.id);
  await run(AddNote, { text: "buy bread" });
  const quick = at("Quick notes/buy bread.md");
  await run(DailyNote, { date: "2024-02-29" });
  const day = at("Daily/2024-02-29.md");
  // another file of that folder is no day's note
  await run(WriteFile, { uri: at("Daily/template.md"), text: "# {{date}}\n" });
  expect(await ids()).toEqual([day, quick]);
  // it keeps its day when it is written in later
  await run(WriteFile, { uri: day, text: "# 2024-02-29\n\nSnow.\n" });
  const listed = (await run(ListNotes)).notes[0];
  expect(listed).toEqual({
    id: day,
    text: "# 2024-02-29\n\nSnow.",
    at: Date.parse("2024-02-29T00:00:00Z"),
  });
  await run(RemoveNote, { id: day, confirm: false });
  expect(await ids()).toEqual([quick]);
  await run(RestoreNote, listed);
  expect(await ids()).toEqual([day, quick]);
  expect((await run(ReadFile, { uri: day })).text).toContain("Snow.");
  // one folder for both: each once
  await run(SetSetting, { key: `${ID}/daily-folder`, value: "Quick notes", scope: "workspace" });
  await run(DailyNote, { date: "2024-03-01" });
  expect(await ids()).toEqual([at("Quick notes/2024-03-01.md"), quick]);
});

test("what is copied is told to whoever copied it alone, in a few words", async () => {
  const app = await testApplication([l10n, workbench, withServer(files, filesServer), notes], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await app.call("share", "bob", "write");
  const pages = {
    alice: new Subscriber("alice", await app.connect("alice")),
    bob: new Subscriber("bob", await app.connect("bob")),
  };
  await run(ShowWorkbench);
  await app.runAs("bob", ShowWorkbench);
  const told = (user: "alice" | "bob") =>
    ((pages[user].model(dialogsView(user))?.notifications ?? []) as Json[]).map((n) => n.message);
  const id = at("Daily/2024-02-29.md");
  await run(WriteFile, { uri: id, text: "# 2024-02-29\n\nBetween us.\n" });
  expect((await run(CopyNote, { id })).text).toContain("Between us.");
  await pages.alice.until(() => told("alice").length === 1);
  expect(told("alice")).toEqual(["Copied: 2024-02-29"]);
  await run(NewNote, { text: "mine" });
  await pages.alice.until(() => told("alice").length === 2);
  expect(told("bob")).toEqual([]);
});
