// notes-export, installed while the notes runtime runs (statewalker-root#831, N4): it adds an
// Export action to the notes view through notes' actions point, keeps every export in its own
// instance, shows them in an Exports view and to agents; removed, its action and commands go and
// its data stays, so a reinstall finds the exports again (ADR fragment-lifecycle).

import { Subscriber } from "@statewalker/core.app-runtime";
import { localHost } from "@statewalker/core.host.node";
import { AddNote, NOTES_VIEW, ShowNotes } from "@statewalker/fragment.notes/api";
import { ID as EXPORT, ExportNotes, ListExports } from "@statewalker/fragment.notes-export/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/notes-export";

test("installed live, notes-export adds Export to the notes view; removed, its data stays", async () => {
  const h = localHost(catalog);
  const api = (method: string, ...args: unknown[]) =>
    h.api("runtime", RT, method, ...args) as Promise<Json>;
  const run = (command: { id: string }, args: object = {}) => api("run", command.id, args);
  await api("create", { id: RT, owner: "test", application: "org.statewalker.app.notes" });
  expect((await api("describe")).fragments).not.toContain(EXPORT);
  await run(AddNote, { text: "one" });
  await run(AddNote, { text: "two" });

  const tab = new Subscriber("tab", h.connect(RT));
  await run(ShowNotes);
  await tab.until(() => tab.model(NOTES_VIEW)?.notes?.length === 2);
  expect(tab.model(NOTES_VIEW).actions).toEqual([]);

  await api("install", EXPORT);
  await tab.until(() => tab.model(NOTES_VIEW).actions.length === 1);
  expect(tab.model(NOTES_VIEW).actions).toEqual([{ source: EXPORT, title: "Export" }]);
  expect(await tab.act(NOTES_VIEW, "action", { source: EXPORT })).toEqual({ ok: true });
  await tab.until(() => tab.model(NOTES_VIEW).status);
  expect(tab.model(NOTES_VIEW).status).toBe("Exported 2 notes");

  // an agent's export, and the list of them
  expect(await run(ExportNotes)).toMatchObject({ count: 2, version: "0.1.0" });
  const { exports } = await run(ListExports);
  expect(exports.map((e: Json) => e.notes.map((n: Json) => n.text))).toEqual([
    ["one", "two"],
    ["one", "two"],
  ]);
  const tools = ((await api("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(expect.arrayContaining(["org_statewalker_notes-export__list"]));

  await api("remove", EXPORT);
  await tab.until(() => tab.model(NOTES_VIEW).actions.length === 0);
  await expect(run(ListExports)).rejects.toThrow(/No command/);
  h.sleep();
  await api("install", EXPORT);
  expect((await run(ListExports)).exports.length).toBe(2);
});
