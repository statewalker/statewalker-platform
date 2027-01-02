// The notes fragment on its own test application (statewalker-platform#338): the fragment and what
// it requires (system.l10n's L10n, system.workbench's Workbench; the runtime's Views), driven
// through its commands and its view, signed in through the edge: notes added, listed, copied,
// removed and kept across a sleep; an empty note and a missing one refused with their codes; the Notes view follows and adds; what
// agents and MCP reach; a reader lists but adds nothing; a stranger is refused.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AddNote,
  CopyNote,
  ListNotes,
  NewNote,
  notesViewOf,
  RemoveNote,
  ShowNotes,
} from "../src/api.js";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const notes = await fragmentPackage(new URL("..", import.meta.url));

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
  await expect(run(AddNote, { text: "" })).rejects.toMatchObject({ code: "invalid-input" });
  await expect(run(NewNote, { text: " " })).rejects.toMatchObject({
    code: "empty",
    message: "A note cannot be empty",
  });
  await expect(run(RemoveNote, { id: "n99", confirm: false })).rejects.toMatchObject({
    code: "not-found",
    message: 'No note "n99"',
    data: { id: "n99" },
  });
  expect(texts(await run(ListNotes))).toEqual(["buy bread", "call Ada"]);
  expect(await run(CopyNote, { id: bread.id })).toEqual({ text: "buy bread" });
  app.sleep();
  expect(texts(await run(ListNotes))).toEqual(["buy bread", "call Ada"]);
  expect(await run(RemoveNote, { id: bread.id, confirm: false })).toEqual({ id: bread.id });
  expect(texts(await run(ListNotes))).toEqual(["call Ada"]);
  // removed in the view, its notice has Undo, which puts it back in its place
  await run(AddNote, { text: "sweep" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowNotes);
  await run(ShowWorkbench);
  await tab.until(() => tab.model(surfaceId)?.notes?.length === 2);
  const first = { id: tab.model(surfaceId).notes[0].id };
  const kept = tab.act(surfaceId, "remove", first);
  await answer(tab, "alice", "Remove the note “call Ada”?", "cancel");
  await kept;
  expect(texts(await run(ListNotes))).toEqual(["call Ada", "sweep"]);
  const gone = tab.act(surfaceId, "remove", first);
  await answer(tab, "alice", "Remove the note “call Ada”?");
  await gone;
  expect(texts(await run(ListNotes))).toEqual(["sweep"]);
  const own = dialogsView("alice");
  const notice = () =>
    tab.model(own)?.notifications?.find((n: Json) => n.message === "Note removed: call Ada");
  await tab.until(() => notice());
  const [{ command, args }] = notice().actions;
  await tab.act(own, "run", { command, args });
  expect(texts(await run(ListNotes))).toEqual(["call Ada", "sweep"]);
}, 60_000);

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("the Notes view follows the notes and adds one", async () => {
  const { app, run } = await notesRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowNotes);
  expect(surfaceId).toBe(notesViewOf("alice"));
  await tab.until(() => tab.model(surfaceId)?.empty === "No notes yet");
  await run(AddNote, { text: "buy bread" });
  await tab.until(() => tab.model(surfaceId).notes?.length === 1);
  expect(await tab.act(surfaceId, "add", { text: "from the view" })).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).notes.length === 2);
  expect(texts(await run(ListNotes))).toEqual(["buy bread", "from the view"]);
}, 60_000);

test("with nobody to ask, a removal says so and removes nothing", async () => {
  const { run } = await notesRuntime();
  const { id } = await run(AddNote, { text: "buy bread" });
  await expect(run(RemoveNote, { id })).rejects.toMatchObject({
    code: "nobody-to-ask",
    message: expect.stringMatching(/^Nobody is there to ask/),
  });
  expect(texts(await run(ListNotes))).toEqual(["buy bread"]);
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
