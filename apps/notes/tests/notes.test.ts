// The notes fragment (org.statewalker.notes) in the notes application: statewalker-platform's old
// apps/notes demo rebuilt on the platform, step N1 of statewalker-root#831. Its notes are kept in
// the fragment's own instance; its commands add, list and remove them (agents and MCP too); its
// view lists them, following the settings "Sort" and "Copy buttons", in the interface language.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import {
  AddNote,
  CopyNote,
  ListNotes,
  NewNote,
  NOTES_VIEW,
  RemoveNote,
  ShowNotes,
} from "@statewalker/fragment.notes/api";
import { OpenFile } from "@statewalker/system.files/api";
import {
  SetLanguage,
  SetSetting,
  ShowWorkbench,
  STATUSBAR,
  WORKBENCH_VIEW,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/notes";

async function notesRuntime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.notes",
  });
  return { h, run };
}

const texts = (notes: { text: string }[]) => notes.map((n) => n.text);

test("notes are added, listed in the order added, removed, and kept across a sleep", async () => {
  const { h, run } = await notesRuntime();
  const b = await run(AddNote, { text: "buy milk" });
  expect(b).toMatchObject({ text: "buy milk" });
  expect(typeof b.id).toBe("string");
  await run(AddNote, { text: "answer Alice" });
  expect(texts((await run(ListNotes)).notes)).toEqual(["buy milk", "answer Alice"]);
  // New Note with its text given asks nothing
  await run(NewNote, { text: "call Bob" });
  await run(RemoveNote, { id: b.id, confirm: false });
  expect(texts((await run(ListNotes)).notes)).toEqual(["answer Alice", "call Bob"]);
  await expect(run(AddNote, { text: "  " })).rejects.toThrow(/empty/i);
  h.sleep();
  expect(texts((await run(ListNotes)).notes)).toEqual(["answer Alice", "call Bob"]);
});

/** Answers the question on the page once it is there. */
async function yes(tab: Subscriber, title: string) {
  const dialog = () => tab.model(WORKBENCH_VIEW)?.dialog as Json;
  await tab.until(() => dialog()?.title === title);
  await tab.act(WORKBENCH_VIEW, "answer", { id: dialog().id, choice: "yes", values: {} });
}

test("the notes view lists them as the settings say, and follows every change", async () => {
  const { h, run } = await notesRuntime();
  await run(AddNote, { text: "pears" });
  await run(AddNote, { text: "apples" });
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowNotes);
  expect(surfaceId).toBe(NOTES_VIEW);
  const shown = () => texts(tab.model(surfaceId)?.notes ?? []);
  await tab.until(() => shown().length === 2);
  expect(shown()).toEqual(["pears", "apples"]);
  expect(tab.model(surfaceId).copyButtons).toBe(true);

  await run(SetSetting, { key: "org.statewalker.notes/sort", value: "alphabetical" });
  await tab.until(() => shown()[0] === "apples");
  await run(SetSetting, { key: "org.statewalker.notes/copy-buttons", value: false });
  await tab.until(() => tab.model(surfaceId).copyButtons === false);
  // what the page draws follows too: its components were sent once, at open, so the rows
  // without a Copy button are the ones the data fills now
  const copies = () => tab.components(surfaceId).filter((c) => /copy/i.test(String(c.id))).length;
  expect(copies()).toBeGreaterThan(0); // the row with Copy stays defined…
  expect(texts(tab.model(surfaceId).withCopy)).toEqual([]); // …and empty
  expect(texts(tab.model(surfaceId).withoutCopy)).toEqual(["apples", "pears"]);

  // added elsewhere (an agent, another tab): the view follows
  await run(AddNote, { text: "cherries" });
  await tab.until(() => shown().length === 3);
  expect(shown()).toEqual(["apples", "cherries", "pears"]);
  // removed from the view itself
  const cherries = tab.model(surfaceId).notes.find((n: Json) => n.text === "cherries");
  await run(ShowWorkbench);
  const removed = tab.act(surfaceId, "remove", { id: cherries.id });
  await yes(tab, "Remove the note “cherries”?");
  expect(await removed).toEqual({ ok: true });
  await tab.until(() => shown().length === 2);
  h.sleep();
});

test("Copy gives the note's text; the view speaks French when the user does", async () => {
  const { h, run } = await notesRuntime();
  const note = await run(AddNote, { text: "the code is 42" });
  expect(await run(CopyNote, { id: note.id })).toEqual({ text: "the code is 42" });
  await expect(run(CopyNote, { id: "nope" })).rejects.toThrow(/nope/);

  const tab = new Subscriber("tab", h.connect(RT));
  await run(RemoveNote, { id: note.id, confirm: false });
  const { surfaceId } = await run(ShowNotes);
  await tab.until(() => tab.model(surfaceId)?.empty);
  expect(tab.model(surfaceId).empty).toBe("No notes yet");
  await run(SetLanguage, { locale: "fr", scope: "workspace" });
  await tab.until(() => tab.model(surfaceId).empty === "Aucune note pour l'instant");
  h.sleep();
});

test("agents list and add notes through MCP; New Note without a text asks, so it needs a page", async () => {
  const { h, run } = await notesRuntime();
  const tools = (await h.api("runtime", RT, "tools")) as { name: string }[] | undefined;
  const names = (tools ?? []).map((t) => t.name);
  expect(names).toEqual(
    expect.arrayContaining(["org_statewalker_notes__list", "org_statewalker_notes__add"]),
  );
  expect(names).not.toContain("org_statewalker_notes__new-note");
  await expect(run(NewNote, {})).rejects.toMatchObject({ code: "unavailable" });
});

test("New Note's notification offers Undo, which removes the note it added (N3b)", async () => {
  const { h, run } = await notesRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId: bench } = await run(ShowWorkbench);
  const note = await run(NewNote, { text: "call Carol" });
  const added = () =>
    (tab.model(bench)?.notifications ?? []).find((n: Json) => /call Carol/.test(n.message));
  await tab.until(() => added());
  expect(added().actions).toEqual([
    { label: "Undo", command: RemoveNote.id, args: { id: note.id, confirm: false } },
    {
      label: "Open",
      command: OpenFile.id,
      args: { path: "resource://notes/Quick notes/call Carol.md" },
    },
  ]);
  // the page runs an action as it runs a menu item: the workbench's `run`
  const [undo] = added().actions;
  await tab.act(bench, "run", { command: undo.command, args: undo.args });
  await expect.poll(async () => texts((await run(ListNotes)).notes)).toEqual([]);
  h.sleep();
});

test("notes puts New Note in the status bar, the notes view in the activity bar (N3c)", async () => {
  const { h, run } = await notesRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId: bench } = await run(ShowWorkbench);
  await tab.until(() => tab.model(bench)?.menus);
  const { status, activity, context } = tab.model(bench).menus;
  expect(status).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ command: NewNote.id, title: "New Note…", align: "start" }),
    ]),
  );
  expect(activity).toEqual([
    expect.objectContaining({ command: ShowNotes.id, title: "Notes", icon: "notebook-pen" }),
  ]);
  // the bars are not context menus
  expect(context.map((i: Json) => i.menu)).not.toContain(STATUSBAR);
  // in the interface language
  await run(SetLanguage, { locale: "fr", scope: "workspace" });
  await tab.until(() =>
    tab.model(bench).menus.status.some((i: Json) => i.title === "Nouvelle note…"),
  );
  h.sleep();
});

test("the notes view writes a note in its client half's NoteEditor, added by its `add` (N11)", async () => {
  const { h, run } = await notesRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowNotes);
  await tab.until(() => tab.model(surfaceId)?.labels);
  // a component of the fragment's client half, not of the page's catalog
  expect(tab.components(surfaceId)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: "composer", component: "NoteEditor" })]),
  );
  expect(tab.model(surfaceId).labels).toMatchObject({ add: "Add", placeholder: "Write a note" });
  expect(await tab.act(surfaceId, "add", { text: "  water the plants " })).toEqual({ ok: true });
  await tab.until(() => texts(tab.model(surfaceId).notes ?? []).length === 1);
  expect(texts(tab.model(surfaceId).notes)).toEqual(["water the plants"]);
  h.sleep();
});
