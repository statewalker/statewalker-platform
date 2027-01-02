// Every file of the projects, to find one by its name (File > Open File…): as the caller sees them,
// dot files and folders left out.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { FindThings } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  FileActions,
  FileSelection,
  type FileSelectionApi,
  FindFiles,
  OpenResource,
  WriteFile,
} from "../src/api.js";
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

test("find-files leaves installed packages out, and says when it leaves out more", async () => {
  // in memory: a disk is asked about each of them, one after the other
  const initialFiles: Record<string, string> = { "/readme.md": "" };
  const fill = (folder: string, files: number) => {
    for (let i = 0; i < files; i++) initialFiles[`/${folder}/f${i}`] = "";
  };
  fill("node_modules/p", 3);
  fill("a/deep", 10_000);
  fill("src", 1);
  registerFilesBackend("many", () => new MemFilesApi({ initialFiles }));
  const s = await testRuntime({ mounts: [{ name: "big", files: { backend: "many" } } as never] });
  const project = (await s.run(FindFiles, {}))?.projects[0];
  expect(project?.truncated).toBe(true);
  expect(project?.paths).toHaveLength(10_000);
  expect(project?.paths.slice(0, 2)).toEqual(["readme.md", "src/f0"]);
  expect(project?.paths.some((p) => p.includes("node_modules"))).toBe(false);
}, 30_000);

test("find-things finds files by the words of their path, a name that starts so first, as the caller", async () => {
  const s = await testRuntime({ mounts: ["notes"] });
  for (const path of ["old/my plan.md", "plan.md", "plan/Été.md", "other.md"])
    await s.run(WriteFile, { uri: `resource://notes/${path}`, text: "x" });
  await s.api("setRules", [{ path: "resource://notes/old", mode: "hidden", agent: true }]);
  const named = async (query: string, token?: string) =>
    (await s.run(FindThings, { query }, token))?.found.map((f) => [f.title, f.detail]);
  expect(await named("PLAN")).toEqual([
    ["plan.md", "notes"],
    ["my plan.md", "notes/old"],
    ["Été.md", "notes/plan"],
  ]);
  expect(await named("plan ete")).toEqual([["Été.md", "notes/plan"]]);
  const agent = asAgent(await s.h.login("alice"), "a");
  expect(await named("my plan", agent)).toEqual([]);
  expect((await s.run(FindThings, { query: "other" }))?.found).toEqual([
    {
      title: "other.md",
      kind: "File",
      icon: "file",
      detail: "notes",
      command: OpenResource.id,
      args: { uri: "resource://notes/other.md" },
    },
  ]);
});

test("find-things finds the entries of the chosen file's menu, with its name", async () => {
  let chosen: string[] = [];
  const menu = defineFragment({
    id: "test.menu",
    title: "Menu",
    contributes: [
      provide(FileSelection, {
        level: "workspace",
        create: () => ({ selection: async () => chosen }) as unknown as FileSelectionApi,
      }),
      provide(FileActions, {
        level: "workspace",
        create: () => ({
          offer: async (uris) => [
            {
              title: "Übersetzen…",
              icon: "languages",
              group: "new",
              command: "x/translate",
              args: { uris: [...uris] },
            },
            { title: "Merge…", group: "new", submenu: { title: "PDF" }, command: "x/merge" },
          ],
        }),
      }),
    ],
  });
  const s = await testRuntime({ mounts: ["notes"], fragments: [menu] });
  const found = async (query: string) => (await s.run(FindThings, { query }))?.found;
  expect(await found("ubersetzen")).toEqual([]);
  chosen = ["resource://notes/offer.docx"];
  const offer = { kind: "offer.docx", command: "x/translate", args: { uris: chosen } };
  expect(await found("ubersetzen")).toEqual([
    { title: "Übersetzen…", icon: "languages", ...offer },
  ]);
  expect((await found("pdf mer"))?.map(({ title }) => title)).toEqual(["PDF: Merge…"]);
});
