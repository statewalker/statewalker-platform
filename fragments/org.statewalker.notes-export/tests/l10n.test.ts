// The sidecar org.statewalker.notes-export.l10n is complete (statewalker/statewalker-root#881):
// every text of the fragment and its menu in French, German and Russian, each keeping the English
// text's placeholders. The files are read from disk: the sidecar depends on this fragment, not the
// other way round. And in a runtime whose language is French, an export job's title and log come
// from the fragment's French texts (here a sidecar of the test's own, with the sidecar's file).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { defineSidecar, type JobDetail } from "@statewalker/core.sdk";
import { AddNote, ShowNotes } from "@statewalker/fragment.notes/api";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import { LOCALE_SETTING } from "@statewalker/system.l10n/api";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { ExportSlowly, ID } from "../src/api.js";
import { notes, notesExport } from "./app.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
/** Every text of the fragment in English, by key, as its code gives them (`ctx.t`). */
const ENGLISH: Record<string, string> = {
  exported: "Exported {count} notes",
  "job.title": "Export {count} notes",
  "job.batch": "Notes {from} to {to} of {total}",
  "exported.one": "Exported 1 note",
  "job.title.one": "Export 1 note",
  "job.done": "Notes exported: {count}",
  "views.exports": "Exports",
  "view.exportNow": "Export Now",
  "view.exportJob": "Export as a job",
  "view.empty": "No exports yet",
  "view.summary": "{count} notes, {at} UTC",
  "view.summary.one": "1 note, {at} UTC",
  "view.open": "Open",
  "file.title": "Notes of {day}",
  "file.folder": "Exports",
};
const read = (locale: string) =>
  JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<string, string>;
const KEYS = [
  ...Object.keys(ENGLISH),
  "menus.file.org.statewalker.notes-export/show",
  "error.not-found",
  "error.no-project",
].sort();

test("the code says each English text the table holds", () => {
  const code = ["index.ts", "workflow.ts"]
    .map((f) => readFileSync(join(import.meta.dirname, "..", "src", f), "utf8"))
    .join("\n");
  for (const [key, english] of Object.entries(ENGLISH))
    if (!key.startsWith("views.")) expect(code, key).toContain(JSON.stringify(english));
});

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = read(locale);
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    for (const name of ENGLISH[key]?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});

test("in French, an export job's title and log are French", async () => {
  const app = await testApplication(
    [
      l10n,
      workbench,
      jobs,
      notes,
      notesExport,
      defineSidecar({ of: ID, locales: { fr: read("fr") } }),
    ],
    { owner: "alice", settings: { [LOCALE_SETTING]: "fr" } },
  );
  await app.run(AddNote, { text: "pain" });
  const { job } = await app.run(ExportSlowly, {});
  let detail: JobDetail | undefined;
  for (const end = Date.now() + 30_000; Date.now() < end; ) {
    detail = await app.run(GetJob, { job });
    if (detail?.status === "complete") break;
    await new Promise((r) => setTimeout(r, 50));
  }
  expect(detail?.title).toBe("Exporter 1 note");
  expect(detail?.log.map((l) => l.text)).toEqual(["Notes 1 à 1 sur 1", "Notes exportées : 1"]);
}, 60_000);

test("in French, the notes view's Export says its message in the fragment's own French", async () => {
  const app = await testApplication(
    [l10n, workbench, notes, notesExport, defineSidecar({ of: ID, locales: { fr: read("fr") } })],
    { owner: "alice", settings: { [LOCALE_SETTING]: "fr" } },
  );
  await app.run(AddNote, { text: "pain" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowNotes);
  await tab.until(() => tab.model(surfaceId)?.actions?.length);
  const [action] = tab.model(surfaceId).actions as { key: string }[];
  await tab.act(surfaceId, "action", { key: action?.key });
  await tab.until(() => tab.model(surfaceId).status);
  expect(tab.model(surfaceId).status).toBe("1 note exportée");
}, 60_000);
