// Projects in the one composite file system (statewalker-root#857, ADR
// projects-natures-builders-and-history 3-6): a folder with `.project/manifest.json`, found by a
// lazy scan of each mount with a depth limit, never inside another project, cached and kept
// current by the change stream; declared projects win over manifests; "Open as project…"; and
// what a caller sees: no project they cannot see, no manifest they cannot read, and a manifest
// grants no access.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  Delete,
  EditMount,
  OpenAsProject,
  ProjectOf,
  Projects,
  ReadFile,
  WatchFiles,
  WriteFile,
} from "../src/api.js";
import { tempDir, testRuntime, until } from "./app.js";

const manifest = (uri: string, m: object) => ({
  uri: `${uri}/.project/manifest.json`,
  text: JSON.stringify(m),
});

test("projects are found by their manifest across mounts, within the depth, never nested", async () => {
  const disk = tempDir();
  mkdirSync(join(disk, ".project"));
  writeFileSync(join(disk, ".project/manifest.json"), JSON.stringify({ name: "Disk" }));
  mkdirSync(join(disk, "inner/.project"), { recursive: true });
  writeFileSync(join(disk, "inner/.project/manifest.json"), "{}");
  const { run } = await testRuntime({
    mounts: ["notes", { name: "disk", files: { backend: "node", root: disk } }],
    settings: { "system.files/project-depth": 3 },
  });
  await run(WriteFile, manifest("resource://notes/app", { name: "App", natures: ["web"] }));
  await run(WriteFile, manifest("resource://notes/a/b/c/deep", { name: "Too deep" }));
  await run(WriteFile, manifest("resource://notes/a/b/near", { name: "Near" }));
  const { projects } = await run(Projects, {});
  expect(projects.map((p) => [p.uri, p.name, p.declared])).toEqual([
    ["resource://disk", "Disk", false],
    ["resource://notes/a/b/near", "Near", false],
    ["resource://notes/app", "App", false],
  ]);
  expect(projects.find((p) => p.name === "App")).toMatchObject({
    manifest: { name: "App", natures: ["web"] },
    natures: ["web"],
  });
  expect((await run(ProjectOf, { uri: "resource://notes/app/src/main.ts" })).project?.uri).toBe(
    "resource://notes/app",
  );
  expect((await run(ProjectOf, { uri: "resource://disk/inner/x.md" })).project?.uri).toBe(
    "resource://disk",
  );
  expect((await run(ProjectOf, { uri: "resource://notes/a/x.md" })).project).toBeUndefined();
});

test("the cache follows the change stream: a manifest written inside or outside appears", async () => {
  const disk = tempDir();
  const { run } = await testRuntime({
    mounts: ["notes", { name: "disk", files: { backend: "node", root: disk } }],
  });
  expect((await run(Projects, {})).projects).toEqual([]);
  await run(WriteFile, manifest("resource://notes/lib", { name: "Lib" }));
  expect((await run(Projects, {})).projects.map((p) => p.uri)).toEqual(["resource://notes/lib"]);
  await run(WatchFiles, { uri: "resource://disk" });
  mkdirSync(join(disk, "site/.project"), { recursive: true });
  writeFileSync(join(disk, "site/.project/manifest.json"), JSON.stringify({ name: "Site" }));
  const found = await until(
    () => run(Projects, {}),
    (r) => r.projects.length === 2,
  );
  expect(found.projects.map((p) => p.uri)).toEqual([
    "resource://disk/site",
    "resource://notes/lib",
  ]);
});

test("a declared project stays without a manifest, and its declaration wins over one", async () => {
  const { run } = await testRuntime({
    projects: [
      { path: "resource://notes/shared", name: "Shared", natures: ["docs"] },
      { path: "resource://notes/bare", settings: { "system.files/confirm-delete": false } },
    ],
  });
  await run(WriteFile, manifest("resource://notes/shared", { name: "Mine", natures: ["web"] }));
  await run(WriteFile, manifest("resource://notes/shared/sub", { name: "Nested" }));
  const { projects } = await run(Projects, {});
  expect(projects.map((p) => [p.uri, p.name, p.declared, p.natures])).toEqual([
    ["resource://notes/bare", "bare", true, []],
    ["resource://notes/shared", "Shared", true, ["docs"]],
  ]);
});

test("a caller sees no project they cannot see, no manifest they cannot read; a manifest grants nothing", async () => {
  const { h, run, request, api } = await testRuntime();
  await api("share", "bob", "editor");
  await api("setRules", [
    { path: "resource://notes/secret", mode: "hidden", user: "bob" },
    { path: "resource://notes/app/.project", mode: "hidden", user: "bob" },
    { path: "resource://notes/app/locked.md", mode: "read", user: "bob" },
  ]);
  const bob = await h.login("bob");
  await run(WriteFile, manifest("resource://notes/secret", { name: "Secret" }));
  // a manifest that names rules or roles: nothing reads them as access
  const grants = {
    name: "App",
    rules: [{ path: "resource://notes/secret", mode: "write" }],
    access: { bob: "admin" },
  };
  await run(WriteFile, manifest("resource://notes/app", grants));
  await run(WriteFile, { uri: "resource://notes/app/locked.md", text: "fixed" });
  expect((await run(Projects, {})).projects.map((p) => p.uri)).toEqual([
    "resource://notes/app",
    "resource://notes/secret",
  ]);
  const seen = (await run(Projects, {}, bob)).projects;
  expect(seen).toEqual([
    {
      uri: "resource://notes/app",
      name: "app",
      declared: false,
      natures: [],
      missing: [],
      settings: {},
    },
  ]);
  // through the edge, as bob's requests are served: the manifests grant him nothing
  const read = (uri: string) => request(ReadFile, { uri }, bob);
  expect((await read("resource://notes/secret/.project/manifest.json")).status).toBe(404);
  expect((await read("resource://notes/app/.project/manifest.json")).status).toBe(404);
  expect(
    (await request(WriteFile, { uri: "resource://notes/app/locked.md", text: "mine" }, bob)).status,
  ).toBe(403);
  expect((await request(Projects, {}, bob)).value?.projects.map((p) => p.uri)).toEqual([
    "resource://notes/app",
  ]);
  // a hidden folder is absent, its project too (404, never 403)
  expect((await request(ProjectOf, { uri: "resource://notes/secret/a.md" }, bob)).status).toBe(404);
});

test("open as project writes the folder's manifest; never inside a project, never by a viewer", async () => {
  const { h, run, api } = await testRuntime();
  await run(WriteFile, { uri: "resource://notes/site/index.html", text: "<p>" });
  const opened = await run(OpenAsProject, {
    uri: "resource://notes/site",
    name: "Site",
    natures: ["web"],
  });
  expect(opened).toMatchObject({
    project: { uri: "resource://notes/site", name: "Site", natures: ["web"] },
  });
  const text = (await run(ReadFile, { uri: "resource://notes/site/.project/manifest.json" })).text;
  expect(JSON.parse(text ?? "")).toEqual({ name: "Site", natures: ["web"] });
  await run(WriteFile, { uri: "resource://notes/site/docs/a.md", text: "a" });
  await expect(
    run(OpenAsProject, { uri: "resource://notes/site/docs", name: "Docs" }),
  ).rejects.toThrow(/inside the project/);
  await run(WriteFile, { uri: "resource://notes/other/a.md", text: "a" });
  await api("share", "vic", "viewer");
  const vic = await h.login("vic");
  await expect(
    run(OpenAsProject, { uri: "resource://notes/other", name: "Other" }, vic),
  ).rejects.toThrow();
});

test("open as project never names what the caller cannot see", async () => {
  const { h, run, api } = await testRuntime();
  await api("share", "bob", "editor");
  await api("setRules", [
    { path: "resource://notes/top/secret-plan", mode: "hidden", user: "bob" },
  ]);
  const bob = await h.login("bob");
  await run(WriteFile, manifest("resource://notes/top/secret-plan", { name: "Plan" }));
  await run(WriteFile, { uri: "resource://notes/top/readme.md", text: "top" });
  const res = await h.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${bob}` },
      body: JSON.stringify({
        name: "alice/files",
        args: [OpenAsProject.id, { uri: "resource://notes/top", name: "T" }],
      }),
    }),
  );
  expect(res.status).not.toBe(200);
  expect(await res.text()).not.toContain("secret-plan");
  // still refused: projects do not nest, whoever asks
  await expect(run(OpenAsProject, { uri: "resource://notes/top", name: "T" })).rejects.toThrow(
    /holds the project resource:\/\/notes\/top\/secret-plan/,
  );
});

test("the projects found are the workspace's: project://<name> resolves, and follows the files", async () => {
  const { run, api } = await testRuntime();
  await run(WriteFile, manifest("resource://notes/app", { name: "App" }));
  await run(WriteFile, manifest("resource://notes/lib", { name: "App" }));
  await run(Projects, {});
  // names are unique in the workspace; each project is a handle of its own
  await expect(api("adapters", "project://App")).resolves.toBeDefined();
  await expect(api("adapters", "project://App-2")).resolves.toBeDefined();
  await run(Delete, { uri: "resource://notes/lib", confirm: false });
  await until(
    () =>
      api("adapters", "project://App-2").then(
        () => true,
        () => false,
      ),
    (exists) => !exists,
  );
  await expect(api("adapters", "project://App-2")).rejects.toThrow(/No project "App-2"/);
});

test("one release: a project declared on one of the user's mounts (their profile) is read", async () => {
  const disk = tempDir();
  const { h, run } = await testRuntime();
  await h.api("profile", "alice", "setSetting", "runtime/mounts", [
    {
      name: "disk",
      files: { backend: "node", root: disk },
      projects: [{ path: "site", name: "Site" }],
    },
  ]);
  h.sleep();
  expect((await run(Projects, {})).projects.map((p) => [p.uri, p.name, p.declared])).toEqual([
    ["resource://disk/site", "Site", true],
  ]);
});

test("one release: a user's mount moved keeps the projects it declares itself", async () => {
  const disk = tempDir();
  const { h, run } = await testRuntime();
  await h.api("profile", "alice", "setSetting", "runtime/mounts", [
    {
      name: "disk",
      files: { backend: "node", root: disk },
      projects: [{ path: "site", name: "Site" }],
    },
  ]);
  h.sleep();
  const alice = await h.login("alice");
  expect((await run(Projects, {})).projects.map((p) => p.uri)).toEqual(["resource://disk/site"]);
  await run(EditMount, { name: "disk", mountPoint: "d2" }, alice);
  expect((await run(Projects, {})).projects.map((p) => p.uri)).toEqual(["resource://d2/site"]);
});

test("a project folder whose name an address reads otherwise is found, and holds its files", async () => {
  const { run } = await testRuntime({ mounts: ["notes"] });
  const uri = "resource://notes/web %231";
  await run(WriteFile, manifest(uri, { name: "Web" }));
  await run(WriteFile, { uri: `${uri}/50%25.md`, text: "x" });
  expect((await run(Projects, {})).projects.map((p) => p.uri)).toEqual([uri]);
  expect((await run(ProjectOf, { uri: `${uri}/50%25.md` })).project?.uri).toBe(uri);
  await expect(run(OpenAsProject, { uri, name: "x" })).rejects.toMatchObject({
    code: "already-a-project",
  });
});
