// Settings of a mount (statewalker-root#857): the scope "mount", stored per mount and read below
// the workspace's; "project" means a project's own (its manifest or declaration). For one release
// "project" on a mount sets the mount's, `project://<mount>` reads the mount, a format-1 runtime's
// `settings/project/<mount>/…` values move to the mount on wake, and an import's `settings.project`
// reads as `settings.mount`.

import { type Application, defineFragment, newCatalog } from "@statewalker/core.kernel";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const kept = defineFragment({ id: "org.example.kept", version: "1.0.0", settings: { mode: "a" } });
const app: Application = { id: "org.example.app.kept", version: "1.0.0", fragments: [kept.id] };
const catalog = newCatalog([app], [kept]);
const RT = "alice/rt";
const KEY = "org.example.kept/mode";

const setup = async () => {
  const disks = new Map<string, ReturnType<typeof newFakeDoStorage>>();
  const storage = (key: string) => {
    let disk = disks.get(key);
    if (!disk) {
      disk = newFakeDoStorage();
      disks.set(key, disk);
    }
    return disk;
  };
  const h = localHost(catalog, { storage });
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  return { h, disks, api: (m: string, ...a: unknown[]) => h.api("runtime", RT, m, ...a) };
};

test("a mount's settings are the scope 'mount', below the workspace's in reach", async () => {
  const { api } = await setup();
  await api("setSetting", "mount://notes", KEY, "m");
  expect(await api("setting", "mount://notes", KEY)).toEqual({ value: "m", from: "mount" });
  expect(await api("setting", "resource://notes/a.md", KEY)).toEqual({ value: "m", from: "mount" });
  expect(await api("setting", `workspace://${RT}`, KEY)).toEqual({ value: "a", from: "fragment" });
  // one release: project://<mount> is the mount
  expect(await api("setting", "project://notes", KEY)).toEqual({ value: "m", from: "mount" });
  const doc = (await api("exportRuntime")) as { settings: Record<string, unknown> };
  expect(doc.settings.mount).toEqual({ notes: { [KEY]: "m" } });
});

test("a format-1 runtime's project settings become its mounts' on wake; an old import reads", async () => {
  const { h, disks, api } = await setup();
  const disk = disks.get(`runtime:${RT}`);
  const sql = disk?.sql;
  const row = sql?.exec("SELECT v FROM kv WHERE k = 'config'").toArray()[0];
  const { mounts, projects: _, ...config } = JSON.parse(String(row?.v));
  sql?.exec(
    "UPDATE kv SET v = ? WHERE k = 'config'",
    JSON.stringify({ ...config, formatVersion: 1, projects: mounts }),
  );
  sql?.exec("INSERT INTO kv (k, v) VALUES (?, ?)", `settings/project/notes/${KEY}`, '"old"');
  h.sleep();
  expect(await api("setting", "resource://notes/a.md", KEY)).toEqual({
    value: "old",
    from: "mount",
  });
  const dump = (await api("dump")) as Record<string, unknown>;
  expect(Object.keys(dump).filter((k) => k.startsWith("settings/"))).toEqual([
    `settings/mount/notes/${KEY}`,
  ]);
  // an import written before: `settings.project`
  await h.api("runtime", "alice/copy", "importRuntime", {
    id: "alice/copy",
    owner: "alice",
    bundle: {
      formatVersion: 1,
      application: { id: app.id, version: "1.0.0" },
      overlay: { add: [], exclude: [] },
      projects: ["notes"],
      settings: { workspace: {}, project: { notes: { [KEY]: "imported" } } },
    },
  });
  expect(await h.api("runtime", "alice/copy", "setting", "resource://notes/a.md", KEY)).toEqual({
    value: "imported",
    from: "mount",
  });
});
