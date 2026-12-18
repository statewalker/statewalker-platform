// The sidecar org.statewalker.notes-export.l10n is complete (statewalker/statewalker-root#881):
// every text of the fragment and its menu in French, German and Russian, each keeping the English
// text's placeholders. The files are read from disk: the sidecar depends on this fragment, not the
// other way round. And in a runtime whose language is French, an export job's title and log come
// from the fragment's French texts (here a sidecar of the test's own, with the sidecar's file).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { testApplication } from "@statewalker/core.host.node/testing";
import { defineSidecar, type JobDetail } from "@statewalker/core.kernel";
import notes from "@statewalker/fragment.notes";
import { AddNote } from "@statewalker/fragment.notes/api";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import { LOCALE_SETTING } from "@statewalker/system.l10n/api";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { ExportSlowly, ID } from "../src/api.js";
import notesExport from "../src/index.js";
import { TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "..", "org.statewalker.notes-export.l10n", "src");
const ENGLISH: Record<string, string> = TEXTS;
const read = (locale: string) =>
  JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<string, string>;
const KEYS = [...Object.keys(ENGLISH), "menus.view.org.statewalker.notes-export/show"].sort();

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
  expect(detail?.title).toBe("Exporter 1 notes");
  expect(detail?.log.map((l) => l.text)).toEqual(["Notes 1 à 1 sur 1", "1 notes exportées"]);
}, 60_000);
