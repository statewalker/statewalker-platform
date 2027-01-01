// The Research application on the in-process host: what it is made of, where its views stand, and
// a collection its members share.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import type { Application } from "@statewalker/core.sdk";
import { ListDocuments, MakeCollection } from "@statewalker/fragment.collections/api";
import { ListRecipes, MakeReport } from "@statewalker/fragment.reports/api";
import { WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { researchApp } from "../application.ts";
import { catalog } from "../catalog.ts";

const RT = "test/research";
// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

test("its fragments are in the catalog, each with its languages where it has them", () => {
  expect(catalog.applications.get(researchApp.id)).toBe(researchApp);
  for (const id of researchApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
  for (const id of ["collections", "chat", "reports", "search", "web-pages"])
    expect(catalog.fragments.has(`org.statewalker.${id}.l10n`), id).toBe(true);
});

test("a collection made and read; a report needs a model; its page opens on its views", async () => {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", { id: RT, owner: "test", application: researchApp.id });
  const { layout } = (await h.api("runtime", RT, "describe")) as { layout: Application["layout"] };
  expect(layout?.map((view) => (view as { command: string }).command)).toEqual([
    "org.statewalker.chat/sessions",
    "org.statewalker.chat/start",
    "org.statewalker.collections/show",
    "system.explorer/show-explorer",
    "org.statewalker.reports/show",
  ]);
  const tab = new Subscriber("tab", h.connect(RT));
  for (const { command } of layout as { command: string }[]) {
    const { surfaceId } = await run({ id: command });
    await tab.until(() => tab.model(surfaceId));
  }
  await run(WriteFile, { uri: "resource://notes/roof/a.md", text: "# A\n\n9200 euros.\n" });
  const { uri: collection } = await run(MakeCollection, { title: "Roof", files: ["notes/roof"] });
  const { documents } = await run(ListDocuments, { collection });
  expect(documents.map((d: Json) => d.path)).toEqual(["notes/roof/a.md"]);
  expect((await run(ListRecipes)).recipes).toHaveLength(6);
  await expect(run(MakeReport, { collection, recipe: "summary" })).rejects.toThrow("No model");
  h.sleep();
}, 60_000);
