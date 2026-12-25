// The search (org.statewalker.search) in the notes application: a note is found by its words as
// soon as it is written, and no more once it is deleted.

import { localHost } from "@statewalker/core.host.node";
import { Search } from "@statewalker/fragment.search/api";
import { Delete, WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/search";

test("a note is found by its words, and follows its file", async () => {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.notes",
    mounts: ["notes"],
  });
  const found = async (query: string) =>
    (await run(Search, { query })).results.map((hit: Json) => hit.path);
  const uri = "resource://notes/House/Roof.md";
  await run(WriteFile, { uri, text: "# Roof\n\nSlates and gutters.\n" });
  expect(await found("gutters")).toEqual(["House/Roof.md"]);
  await run(Delete, { uri, confirm: false });
  expect(await found("gutters")).toEqual([]);
});
