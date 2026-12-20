// PORTED from fragments/org.statewalker.notes/tests/app.test.ts (statewalker/statewalker-root#961):
// the same steps on the rewritten fragment, plus its declared errors (`not-found`, `empty`).
//
// The notes fragment on its own test application (statewalker-platform#338): the fragment and what
// it requires (system.l10n's L10n, system.workbench's Workbench; the runtime's Views), driven
// through its commands and its view, signed in through the edge: notes added, listed, copied,
// removed and kept across a sleep; an empty note refused; the Notes view follows and adds; what
// agents and MCP reach; a reader lists but adds nothing; a stranger is refused.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import {
  AddNote,
  CopyNote,
  ListNotes,
  NewNote,
  NOTES_VIEW,
  RemoveNote,
  ShowNotes,
} from "../src/api.ts";
import notes from "../src/index.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function notesRuntime() {
  const app = await testApplication([l10n, workbench, notes], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}
const texts = (list: { notes: { text: string }[] }) => list.notes.map((n) => n.text);

test("notes added, listed, copied and removed, kept across a sleep; an empty one refused", async () => {
  const { app, run } = await notesRuntime();
  const bread = await run(AddNote, { text: "buy bread" });
  expect(bread).toMatchObject({ text: "buy bread", id: expect.any(String) });
  await run(NewNote, { text: "call Ada" });
  await expect(run(AddNote, { text: "" })).rejects.toThrow();
  expect(texts(await run(ListNotes))).toEqual(["buy bread", "call Ada"]);
  expect(await run(CopyNote, { id: bread.id })).toEqual({ text: "buy bread" });
  app.sleep();
  expect(texts(await run(ListNotes))).toEqual(["buy bread", "call Ada"]);
  expect(await run(RemoveNote, { id: bread.id })).toEqual({ id: bread.id });
  expect(texts(await run(ListNotes))).toEqual(["call Ada"]);
  // declared errors: a note no longer there, a blank note from New Note (the input schema refuses
  // a blank one from Add Note: its `text` is `\\S`)
  await expect(run(RemoveNote, { id: bread.id })).rejects.toThrow(`No note "${bread.id}"`);
  await expect(run(CopyNote, { id: "n99" })).rejects.toThrow('No note "n99"');
  await expect(run(NewNote, { text: "  " })).rejects.toThrow("A note cannot be empty");
  await expect(run(AddNote, { text: "  " })).rejects.toThrow(/text: The note's text \(not empty\)/);
}, 60_000);

test("the Notes view follows the notes and adds one", async () => {
  const { app, run } = await notesRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowNotes);
  expect(surfaceId).toBe(NOTES_VIEW);
  await tab.until(() => tab.model(surfaceId)?.empty === "No notes yet");
  await run(AddNote, { text: "buy bread" });
  await tab.until(() => tab.model(surfaceId).notes?.length === 1);
  expect(await tab.act(surfaceId, "add", { text: "from the view" })).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).notes.length === 2);
  expect(texts(await run(ListNotes))).toEqual(["buy bread", "from the view"]);
}, 60_000);

test("agents and MCP reach list, add and remove; a reader lists, a stranger nothing", async () => {
  const { app, run } = await notesRuntime();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining([
      "org_statewalker_notes__list",
      "org_statewalker_notes__add",
      "org_statewalker_notes__remove",
    ]),
  );
  expect(tools).not.toContain("org_statewalker_notes__show");
  await run(AddNote, { text: "buy bread" });
  await app.call("share", "carol", "read");
  expect(texts(await app.runAs("carol", ListNotes))).toEqual(["buy bread"]);
  await expect(app.runAs("carol", AddNote, { text: "hers" })).rejects.toThrow(/may not/);
  await expect(app.runAs("mallory", ListNotes)).rejects.toThrow();
  expect(texts(await run(ListNotes))).toEqual(["buy bread"]);
}, 60_000);
