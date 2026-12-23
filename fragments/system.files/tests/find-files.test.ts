// Every file of the projects, to find one by its name (File > Open File…): as the caller sees them,
// dot files and folders left out.

import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { expect, test } from "vitest";
import { FindFiles, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

test("find-files lists each project's files, but not what is hidden from the caller", async () => {
  const s = await testRuntime({ mounts: ["notes", "other"] });
  for (const path of ["notes/a.md", "notes/docs/b.md", "notes/.git/config", "notes/docs/secret.md"])
    await s.run(WriteFile, { uri: `resource://${path}`, text: "x" });
  await s.api("setRules", [
    { path: "resource://notes/docs/secret.md", mode: "hidden", agent: true },
  ]);
  const of = (r: { projects: { uri: string; paths: string[] }[] } | undefined) =>
    r?.projects.map((p) => [p.uri, [...p.paths].sort()]);
  expect(of(await s.run(FindFiles, {}))).toEqual([
    ["resource://notes", ["a.md", "docs/b.md", "docs/secret.md"]],
    ["resource://other", []],
  ]);
  const agent = asAgent(await s.h.login("alice"), "a");
  expect(of(await s.run(FindFiles, {}, agent))?.[0]).toEqual([
    "resource://notes",
    ["a.md", "docs/b.md"],
  ]);
});
