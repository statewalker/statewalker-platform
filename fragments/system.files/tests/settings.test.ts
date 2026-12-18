// Project settings (statewalker-root#857, ADR projects-natures-builders-and-history 7): the
// manifest's `settings` are the narrowest scope, over the workspace's and everything wider, for
// every resource in the project; a declaration's win over the manifest's. The files commands read
// them: Delete asks for no confirmation in a project whose manifest turns it off.

import { expect, test } from "vitest";
import { Delete, StatFile, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

const KEY = "system.files/confirm-delete";
const manifest = (uri: string, m: object) => ({
  uri: `${uri}/.project/manifest.json`,
  text: JSON.stringify(m),
});

test("the manifest's settings are the project scope, narrowest of all", async () => {
  const { run, api } = await testRuntime({
    projects: [
      { name: "notes", projects: [{ path: "declared", settings: { [KEY]: "declared" } }] },
    ],
  });
  await run(WriteFile, manifest("resource://notes/app", { settings: { [KEY]: false } }));
  await run(WriteFile, manifest("resource://notes/declared", { settings: { [KEY]: "manifest" } }));
  await api("setSetting", "workspace://alice/files", KEY, "workspace");
  const setting = (uri: string) => api("setting", uri, KEY);
  expect(await setting("resource://notes/app/src/a.ts")).toEqual({ value: false, from: "project" });
  expect(await setting("resource://notes/app")).toEqual({ value: false, from: "project" });
  expect(await setting("resource://notes/declared/a.md")).toEqual({
    value: "declared",
    from: "project",
  });
  expect(await setting("resource://notes/elsewhere.md")).toEqual({
    value: "workspace",
    from: "workspace",
  });
  // a manifest changed is read again
  await run(WriteFile, manifest("resource://notes/app", { settings: {} }));
  expect(await setting("resource://notes/app/src/a.ts")).toEqual({
    value: "workspace",
    from: "workspace",
  });
});

test("Delete follows the project's confirm-delete: no dialog in a project that turns it off", async () => {
  const { run } = await testRuntime();
  await run(WriteFile, manifest("resource://notes/quick", { settings: { [KEY]: false } }));
  await run(WriteFile, { uri: "resource://notes/quick/tmp.txt", text: "x" });
  expect(await run(Delete, { uri: "resource://notes/quick/tmp.txt" })).toEqual({
    deleted: ["resource://notes/quick/tmp.txt"],
  });
  expect((await run(StatFile, { uri: "resource://notes/quick/tmp.txt" })).exists).toBe(false);
});
