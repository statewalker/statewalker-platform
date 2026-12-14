// Changing a runtime's fragments: a set that does not hold together is refused and not stored.

import { beforeEach, expect, test } from "vitest";
import { catalog as notesCatalog } from "../apps/catalog.ts";
import { notesApp } from "../apps/notes.ts";
import { FILES } from "../fragments/files/api.ts";
import { IMAGE } from "../fragments/image/api.ts";
import { MARKDOWN } from "../fragments/markdown/api.ts";
import { localHost } from "../src/hosts/local-host.ts";
import { newCatalog } from "../src/model/catalog.ts";
import { command, defineFragment } from "../src/model/fragment.ts";
import { commandToken } from "../src/model/tokens.ts";

// A fragment whose command id is the markdown fragment's own.
const clash = defineFragment({
  id: "org.example.clash",
  version: "1.0.0",
  contributes: () => [
    command(commandToken<{ uri: string }, string>("markdown/save"), async () => ""),
  ],
});

const catalog = newCatalog([notesApp], [...notesCatalog.fragments.values(), clash]);
let rt: (method: string, ...args: unknown[]) => Promise<unknown>;

beforeEach(async () => {
  const h = localHost(catalog);
  rt = (method, ...args) => h.api("runtime", "alice/notes", method, ...args);
  await rt("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
});

test("a taken command id refuses the install, and the runtime keeps working", async () => {
  await expect(rt("install", clash.id)).rejects.toThrow(
    'Fragment "org.example.clash": command "markdown/save" is taken',
  );
  expect((await rt("describe")) as { fragments: string[] }).toMatchObject({
    fragments: notesApp.fragments,
  });
  expect(await rt("commands")).toContainEqual(expect.objectContaining({ id: "markdown/save" }));
});

test("removing a fragment others require is refused", async () => {
  await expect(rt("remove", FILES)).rejects.toThrow(
    `Fragment "${MARKDOWN}" requires adapter "files/content", which nothing in this runtime provides`,
  );
  expect(((await rt("describe")) as { fragments: string[] }).fragments).toContain(FILES);
});

test("a fragment nobody requires installs and removes", async () => {
  expect(await rt("install", IMAGE)).toContain(IMAGE);
  expect(await rt("remove", IMAGE)).not.toContain(IMAGE);
});
