// Changing a runtime's fragments: a set that does not hold together is refused and not stored.

import { localHost } from "@statewalker/core.host.node";
import { command, commandToken, defineFragment, newCatalog } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { beforeEach, expect, test } from "vitest";
import { notesApp } from "../application.ts";
import { catalog as notesCatalog } from "../catalog.ts";

// A fragment declaring a command under the markdown fragment's id.
const clash = defineFragment({
  id: "org.example.clash",
  contributes: [
    command(
      commandToken("org.statewalker.markdown/save", {
        title: "Save",
        input: s.json<{ uri: string }>({ type: "object" }),
        output: s.json<string>({}),
      }),
      async () => "",
    ),
  ],
});

const catalog = newCatalog([notesApp], [...notesCatalog.fragments.values(), clash]);
let rt: (method: string, ...args: unknown[]) => Promise<unknown>;

beforeEach(async () => {
  const h = localHost(catalog);
  rt = (method, ...args) => h.api("runtime", "alice/notes", method, ...args);
  await rt("create", { id: "alice/notes", owner: "alice", application: notesApp.id });
});

test("a command under another fragment's id refuses the install, and the runtime keeps working", async () => {
  await expect(rt("install", clash.id)).rejects.toThrow(
    'Fragment "org.example.clash": command "org.statewalker.markdown/save" is not under "org.example.clash/"',
  );
  expect((await rt("describe")) as { fragments: string[] }).toMatchObject({
    fragments: notesApp.fragments,
  });
  expect(await rt("commands")).toContainEqual(
    expect.objectContaining({ id: "org.statewalker.markdown/save" }),
  );
});

test("removing a fragment others require is refused", async () => {
  await expect(rt("remove", FILES)).rejects.toThrow(
    `Fragment "${FILES}" is required by "${MARKDOWN}"`,
  );
  expect(((await rt("describe")) as { fragments: string[] }).fragments).toContain(FILES);
});

test("a fragment nobody requires installs and removes", async () => {
  expect(await rt("install", IMAGE)).toContain(IMAGE);
  expect(await rt("remove", IMAGE)).not.toContain(IMAGE);
});

test("describe reports the application's brand and initial layout, for the page (#333, #340)", async () => {
  const described = (await rt("describe")) as {
    branding: Record<string, string>;
    layout: { command: string }[];
  };
  expect(described.branding).toEqual({ title: "Notes", accent: "#2f6fde" });
  expect(described.layout.map((v) => v.command)).toEqual([
    "system.explorer/show-explorer",
    "org.statewalker.notes/show",
  ]);
});
