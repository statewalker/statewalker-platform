// The notes-export fragment on its own test application (statewalker-platform#338): the fragment
// and what it requires (org.statewalker.notes' Notes, system.l10n's L10n; the runtime's Views),
// with system.workbench, driven through its commands and the notes view, signed in through the
// edge: an export keeps the notes as they were, stamped with its version, across a sleep; the
// notes view offers it as an action; the Exports view lists them; a reader exports nothing.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { AddNote, notesViewOf, ShowNotes } from "@statewalker/fragment.notes/api";
import { ListFiles, Mount, ReadFile, Unmount, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import {
  EXPORTS_VIEW,
  ExportNotes,
  ListExports,
  OpenExport,
  ShowExports,
  VERSION,
} from "../src/api.js";
import { files, notes, notesExport } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function exportRuntime() {
  const app = await testApplication([l10n, workbench, files, notes, notesExport], {
    owner: "alice",
  });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("an export keeps the notes as they were, stamped with its version, across a sleep", async () => {
  const { app, run } = await exportRuntime();
  await run(AddNote, { text: "buy bread" });
  const first = await run(ExportNotes);
  expect(first).toMatchObject({ count: 1, version: VERSION });
  await run(AddNote, { text: "call Ada" });
  await run(ExportNotes);
  app.sleep();
  const { exports } = await run(ListExports);
  expect(exports.map((e: Json) => [e.version, e.notes.map((n: Json) => n.text)])).toEqual([
    [VERSION, ["buy bread"]],
    [VERSION, ["buy bread", "call Ada"]],
  ]);
  expect(exports[0].id).toBe(first.id);
}, 60_000);

test("the notes view offers Export; the Exports view lists what it made", async () => {
  const { app, run } = await exportRuntime();
  await run(AddNote, { text: "buy bread" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowNotes);
  expect(surfaceId).toBe(notesViewOf("alice"));
  await tab.until(() => tab.model(surfaceId)?.actions?.length);
  const action = tab.model(surfaceId).actions.find((a: Json) => a.title === "Export");
  expect(action).toBeDefined();
  expect(await tab.act(surfaceId, "action", { key: action.key })).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).status);
  expect((await run(ListExports)).exports).toHaveLength(1);

  const { surfaceId: exportsView } = await run(ShowExports);
  expect(exportsView).toBe(EXPORTS_VIEW);
  await tab.until(() => JSON.stringify(tab.model(exportsView) ?? {}).includes("1 note, "));
}, 60_000);

test("a reader lists the exports but makes none", async () => {
  const { app, run } = await exportRuntime();
  await run(AddNote, { text: "buy bread" });
  await run(ExportNotes);
  await app.call("share", "carol", "read");
  expect((await app.runAs("carol", ListExports)).exports).toHaveLength(1);
  await expect(app.runAs("carol", ExportNotes)).rejects.toThrow(/may not/);
  expect((await run(ListExports)).exports).toHaveLength(1);
}, 60_000);

test("an export opens as a file of the project, written once", async () => {
  const { app, run } = await exportRuntime();
  await run(AddNote, { text: "buy bread" });
  await run(AddNote, { text: "call Ada" });
  const { id } = await run(ExportNotes);
  // nowhere to keep it: the view says so
  for (const { uri } of (await run(ListFiles, {})).entries)
    await run(Unmount, { name: uri.replace("resource://", ""), confirm: false });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowExports);
  await tab.until(() => tab.model(surfaceId)?.exports?.length);
  await tab.act(surfaceId, "open", { id });
  await tab.until(() => /no project/.test(tab.model(surfaceId).error));

  await run(Mount, { name: "p", backend: "sqlite" });
  await tab.act(surfaceId, "open", { id });
  await tab.until(() => tab.model(surfaceId).error === "");
  const { entries } = await run(ListFiles, { uri: "resource://p/Exports" });
  expect(entries).toHaveLength(1);
  const { uri, name } = entries[0];
  // the day's first has no number
  expect(name).toMatch(/^Notes of \d{4}-\d\d-\d\d\.md$/);
  expect((await run(ReadFile, { uri })).text).toMatch(
    /^# Notes of \d{4}-\d\d-\d\d\n\nbuy bread\n\n---\n\ncall Ada\n$/,
  );
  // what was changed in it since stays
  await run(WriteFile, { uri, text: "mine\n" });
  expect(await run(OpenExport, { id })).toEqual({ uri });
  expect((await run(ReadFile, { uri })).text).toBe("mine\n");
  // the day's second has a number of its own; an earlier version's "… (2)" is another export's
  const { id: second } = await run(ExportNotes);
  const old = uri.replace(/\.md$/, encodeURIComponent(" (2)") + ".md");
  await run(WriteFile, { uri: old, text: "of another export\n" });
  const its = await run(OpenExport, { id: second });
  expect(decodeURIComponent(its.uri)).toMatch(/Notes of \d{4}-\d\d-\d\d, 2\.md$/);
  expect((await run(ReadFile, { uri: its.uri })).text).toMatch(/^# Notes of /);
  await expect(run(OpenExport, { id: "e9" })).rejects.toMatchObject({ code: "not-found" });
}, 60_000);
