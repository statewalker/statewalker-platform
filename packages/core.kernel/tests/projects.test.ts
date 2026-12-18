// Mounts and projects (statewalker-root#857, ADR projects-natures-builders-and-history 2-3): a
// mount is where a storage attaches (`mount://<name>`); a project is a folder with a manifest, or a
// declared one (`project://<name>`), found by the files fragment and kept here (`setProjects`).
// For one release the old names still read: a workspace's `projects` option and a
// `project://<mount>` URI with no project of that name.

import { expect, test } from "vitest";
import { Registry } from "../src/registry.js";
import { Mount, Project, parseUri, Workspace } from "../src/workspace.js";

const data = (uri: string, name: string) => ({
  uri,
  name,
  declared: false,
  natures: [],
  missing: [],
  settings: {},
});

test("mount:// names a mount, project:// a project; resources belong to their mount", () => {
  expect(parseUri("mount://notes")).toEqual({ kind: "mount", mount: "notes" });
  expect(parseUri("project://my%20site")).toEqual({ kind: "project", project: "my site" });
  const ws = new Workspace({ id: "a/w", registry: new Registry(), mounts: ["notes"] });
  const mount = ws.resolve("mount://notes");
  expect(mount).toBeInstanceOf(Mount);
  expect(ws.resource("resource://notes/a.md").mount).toBe(mount);
  expect(ws.resource("resource://notes/a.md").parent).toBe(mount);
});

test("projects found are kept with unique names; a resource knows its project", () => {
  const ws = new Workspace({ id: "a/w", registry: new Registry(), mounts: ["notes", "disk"] });
  ws.setProjects([data("resource://notes/site", "site"), data("resource://disk/site", "site")]);
  expect(ws.projects().map((p) => [p.name, p.root])).toEqual([
    ["site", "resource://notes/site"],
    ["site-2", "resource://disk/site"],
  ]);
  const site = ws.project("site");
  expect(site).toBeInstanceOf(Project);
  expect(site.uri).toBe("project://site");
  expect(ws.resolve("project://site-2")).toBe(ws.project("site-2"));
  expect(ws.resource("resource://notes/site/src/a.ts").project).toBe(site);
  expect(ws.resource("resource://notes/other.md").project).toBeUndefined();
  // a mount's projects found again: the others stay, one whose folder stays keeps its object
  ws.setProjects([{ ...data("resource://notes/site", "site"), natures: ["web"] }], ["notes"]);
  expect(ws.project("site")).toBe(site);
  expect(site.natures).toEqual(["web"]);
  expect(ws.project("site-2").root).toBe("resource://disk/site");
  ws.setProjects([], ["disk"]);
  expect(ws.projects().map((p) => p.name)).toEqual(["site"]);
});

test("for one release: the `projects` option means mounts, project://<mount> reads the mount", () => {
  const ws = new Workspace({ id: "a/w", registry: new Registry(), projects: ["notes"] });
  expect(ws.mounts().map((m) => m.name)).toEqual(["notes"]);
  expect(ws.resolve("project://notes")).toBe(ws.mount("notes"));
  ws.setProjects([data("resource://notes/x", "x")]);
  expect(ws.resolve("project://x")).toBeInstanceOf(Project);
});

test("a rescan never renames a project: a folder that stays keeps its name, whatever the order", () => {
  const ws = new Workspace({ id: "a/w", registry: new Registry(), mounts: ["notes", "disk"] });
  ws.setProjects([data("resource://disk/site", "site")], ["disk"]);
  ws.setProjects([data("resource://notes/site", "site")], ["notes"]);
  const names = () => ws.projects().map((p) => [p.root, p.name]);
  const before = names();
  expect(before).toEqual([
    ["resource://disk/site", "site"],
    ["resource://notes/site", "site-2"],
  ]);
  ws.setProjects([data("resource://notes/site", "site")], ["notes"]);
  ws.setProjects([data("resource://disk/site", "site")], ["disk"]);
  ws.setProjects([data("resource://notes/site", "site"), data("resource://disk/site", "site")]);
  expect(names().sort()).toEqual([...before].sort());
});

test("one release: a project never takes a mount's name, so project://<mount> still reads the mount", () => {
  const ws = new Workspace({ id: "a/w", registry: new Registry(), mounts: ["notes"] });
  ws.setProjects([data("resource://notes", "notes")]);
  expect(ws.projects().map((p) => p.name)).toEqual(["notes-2"]);
  expect(ws.resolve("project://notes")).toBe(ws.mount("notes"));
});
