// `serve node` keeps every object in files (scripts/file-do-storage.ts): a server started again on
// the same folder has the user's mounts (a folder picked in their browser, by its handle's UUID)
// and the files of the runtime's own projects.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { localHost } from "@statewalker/core.host.node";
import { fileDoStorages } from "@statewalker/devkit.app-shell.node";
import { viaFetch } from "@statewalker/devkit.app-shell.node/hosts";
import { Mount, WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "alice/files";

test("a server started again on its folder has the user's mounts and the runtime's files", async () => {
  const dir = mkdtempSync(`${tmpdir()}/serve-node-`);
  const handle = "0b5c3f2e-5a51-4c55-9d8e-0d1c2b3a4f5e";
  const first = localHost(catalog, { storage: fileDoStorages(dir) });
  // through the edge, signed in as the owner: a user mount is a write of their profile
  const run = (h: typeof first, command: { id: string }, args: object) =>
    viaFetch(h.fetch)("runtime", RT, "run", command.id, args) as Promise<Json>;
  await first.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.files",
  });
  await run(first, Mount, { name: "photos", backend: "page-local", handle, title: "Photos" });
  await run(first, WriteFile, { uri: "resource://notes/kept.md", text: "# Kept\n" });
  first.sleep();

  const again = localHost(catalog, { storage: fileDoStorages(dir) });
  const { projects } = (await again.api("runtime", RT, "describe")) as Json;
  const photos = projects.find((p: Json) => p.name === "photos");
  expect(photos).toMatchObject({ title: "Photos" });
  expect(JSON.stringify(photos)).toContain(handle);
  expect(
    await again.api(
      "runtime",
      RT,
      "call",
      "resource://notes/kept.md",
      "system.files/content",
      "text",
    ),
  ).toBe("# Kept\n");
  again.sleep();
});
