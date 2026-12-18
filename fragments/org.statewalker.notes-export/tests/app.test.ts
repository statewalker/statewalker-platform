// The notes-export fragment on its own test application (statewalker-platform#338): the fragment
// and what it requires (org.statewalker.notes' Notes, system.l10n's L10n; the runtime's Views),
// with system.workbench, driven through its commands and the notes view, signed in through the
// edge: an export keeps the notes as they were, stamped with its version, across a sleep; the
// notes view offers it as an action; the Exports view lists them; a reader exports nothing.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import notes from "@statewalker/fragment.notes";
import { AddNote, NOTES_VIEW, ShowNotes } from "@statewalker/fragment.notes/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { EXPORTS_VIEW, ExportNotes, ListExports, ShowExports, VERSION } from "../src/api.js";
import notesExport from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function exportRuntime() {
  const app = await testApplication([l10n, workbench, notes, notesExport], { owner: "alice" });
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
  expect(surfaceId).toBe(NOTES_VIEW);
  await tab.until(() => tab.model(surfaceId)?.actions?.length);
  const action = tab.model(surfaceId).actions.find((a: Json) => a.title === "Export");
  expect(action).toBeDefined();
  expect(await tab.act(surfaceId, "action", { key: action.key })).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).status);
  expect((await run(ListExports)).exports).toHaveLength(1);

  const { surfaceId: exportsView } = await run(ShowExports);
  expect(exportsView).toBe(EXPORTS_VIEW);
  await tab.until(() => JSON.stringify(tab.model(exportsView) ?? {}).includes(VERSION));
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
