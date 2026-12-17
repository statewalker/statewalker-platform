// Mounts: each storage a name and a mount point (resource://<mount point>/…, the longest mount
// point wins), edited while the runtime runs; and a storage a page holds, served over the page's
// storage connection on a host that is not the browser.

import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import { viaFetch } from "@statewalker/devkit.app-shell.node/hosts";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import { EditMount, Mount, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { readText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

function runtime(id: string) {
  const h = localHost(catalog);
  // through the edge, signed in as the runtime's owner: a mount outside the runtime is a write of
  // their profile, made only under their token
  const api = viaFetch(h.fetch);
  const run = (command: { id: string }, args: object) =>
    api("runtime", id, "run", command.id, args) as Promise<Json>;
  const create = () =>
    h.api("runtime", id, "create", { id, owner: "test", application: "org.statewalker.app.files" });
  return { h, run, create };
}

test("mount points: nested ones resolve by the longest; a mount moved keeps its files", async () => {
  const { h, run, create } = runtime("test/mounts");
  await create();
  await run(Mount, { name: "cloud", backend: "sqlite", title: "Cloud" });
  await run(Mount, { name: "team", backend: "sqlite", title: "Team", mountPoint: "cloud/team" });
  await run(WriteFile, { uri: "resource://cloud/a.md", text: "in cloud" });
  await run(WriteFile, { uri: "resource://cloud/team/b.md", text: "in team" });
  // b.md is team's (cloud/team is longer than cloud), not a folder "team" of cloud
  expect(
    await h.api("runtime", "test/mounts", "run", "system.files/list", { uri: "resource://cloud" }),
  ).toMatchObject({ entries: [{ name: "a.md" }] });

  const tab = new Subscriber("tab", h.connect("test/mounts"));
  await run(ShowExplorer, {});
  await tab.until(() => tab.model("explorer")?.rows?.some((r: Json) => r.name === "Team"));
  const team = tab.model("explorer").rows.find((r: Json) => r.name === "Team");
  expect(team).toMatchObject({ uri: "resource://cloud/team", kind: "mount", root: true });
  expect(team.detail).toBe("/cloud/team · sqlite: team");

  // renamed and moved: the same files at the new mount point, nothing at the old one
  expect(
    await run(EditMount, { name: "team", title: "Team Archive", mountPoint: "archive/team" }),
  ).toEqual({ name: "team", title: "Team Archive", mountPoint: "archive/team" });
  expect(await run(ReadFile, { uri: "resource://archive/team/b.md" })).toMatchObject({
    text: "in team",
  });
  await expect(run(ReadFile, { uri: "resource://cloud/team/b.md" })).rejects.toThrow();
  await tab.until(() => tab.model("explorer").rows.some((r: Json) => r.name === "Team Archive"));

  // a mount point taken, or not one, is refused
  await expect(run(EditMount, { name: "team", mountPoint: "cloud" })).rejects.toThrow(
    /mount point of Cloud/,
  );
  await expect(run(EditMount, { name: "team", mountPoint: "Bad Host/x" })).rejects.toThrow(
    /Not a mount point/,
  );
  // the mount and its mount point survive a sleep
  h.sleep();
  expect(await run(ReadFile, { uri: "resource://archive/team/b.md" })).toMatchObject({
    text: "in team",
  });
  h.sleep();
}, 60_000);

test("a storage a page holds: its files reach the runtime over the page's connection", async () => {
  const { h, run, create } = runtime("test/page");
  await create();
  const held = new MemFilesApi(); // the page's OPFS, here in memory
  const page = h.connect("test/page", "storage");
  servePageFiles(page as never, async (spec) => {
    expect(spec).toEqual({ backend: "page-opfs", root: "mine" });
    return held;
  });
  await run(Mount, {
    name: "mine",
    backend: "page-opfs",
    root: "mine",
    title: "Browser Storage",
    mountPoint: "browser",
  });
  // written through the runtime, kept by the page; bytes too (chunks as base64 on the wire)
  await run(WriteFile, { uri: "resource://browser/notes/hello.md", text: "# Hello" });
  expect(await readText(held, "/notes/hello.md")).toBe("# Hello");
  await run(WriteFile, { uri: "resource://browser/b.bin", base64: btoa("\u0000ÿ\u0010") });
  expect(
    await run(ReadFile, { uri: "resource://browser/b.bin", encoding: "base64" }),
  ).toMatchObject({ base64: btoa("\u0000ÿ\u0010"), size: 3 });

  // the page gone: its storage says where its files are
  (page as MessagePort).close();
  h.sleep(); // closes the runtime's end too
  await expect(run(ReadFile, { uri: "resource://browser/notes/hello.md" })).rejects.toThrow(
    /kept by a browser/,
  );
  h.sleep();
}, 60_000);
