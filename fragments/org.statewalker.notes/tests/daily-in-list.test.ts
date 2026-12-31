// The notes of each day are notes as the quick ones (statewalker-platform#982): in the list and
// what is exported from it, removed and put back in their own folder.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import files from "@statewalker/system.files";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { AddNote, DailyNote, ID, ListNotes, RemoveNote, RestoreNote } from "../src/api.js";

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
  await run(RemoveNote, { id: day });
  expect(await ids()).toEqual([quick]);
  await run(RestoreNote, listed);
  expect(await ids()).toEqual([day, quick]);
  expect((await run(ReadFile, { uri: day })).text).toContain("Snow.");
  // one folder for both: each once
  await run(SetSetting, { key: `${ID}/daily-folder`, value: "Quick notes", scope: "workspace" });
  await run(DailyNote, { date: "2024-03-01" });
  expect(await ids()).toEqual([at("Quick notes/2024-03-01.md"), quick]);
});
