// The one tree of the workspace (statewalker/statewalker-root#1135): mounts at their mount points,
// inside each other's folders, and the folders that only lead to one; the same tree in the
// explorer (tree and list) and in a file panel, which goes up to its top; the kinds of storage
// offered in every folder, and a mount made there; a storage that does not answer.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import filesRuntime from "@statewalker/system.files";
import {
  CopyTo,
  Mount,
  MountStorage,
  ReadFile,
  Reconnect,
  StorageTypes,
  WriteFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { ShowSettings } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  CollapseAll,
  MOUNTS_VIEW,
  NewPanel,
  Properties,
  Reveal,
  ShowExplorer,
} from "../src/api.js";
import explorer from "../src/index.js";
import { silent } from "../src/tree.js";

const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

const memory = (title: string, mountPoint: string) => ({
  ...{ type: "memory", values: {}, title, mountPoint },
});

async function setup() {
  const app = await testApplication([l10n, workbench, files, explorer], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  await run(WriteFile, { uri: "resource://notes/docs/plan.md", text: "# Plan" });
  await run(MountStorage, memory("Archive", "notes/docs/archive"));
  await run(MountStorage, memory("Team", "cloud/team"));
  await run(WriteFile, { uri: "resource://notes/docs/archive/old.md", text: "old" });
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowExplorer);
  await tab.until(() => tab.model("explorer")?.rows);
  const rows = (id = "explorer") =>
    (tab.model(id)?.rows ?? []).map((r: Json) => `${"  ".repeat(r.depth ?? 0)}${r.name}`);
  return { run, tab, rows };
}

test("mounts stand in the tree at their paths; a folder that leads to one opens", async () => {
  const { run, tab, rows } = await setup();
  const click = (uri: string, kind: string) => tab.act("explorer", "click", { uri, kind });
  await tab.until(() => rows().includes("  Team"));
  expect(rows()).toEqual(["notes", "  docs", "cloud", "  Team"]);
  const row = (name: string) => tab.model("explorer").rows.find((r: Json) => r.name === name);
  expect(row("cloud")).toMatchObject({ kind: "virtual", uri: "resource://cloud" });
  expect(row("Team")).toMatchObject({ kind: "mount", detail: "/cloud/team · memory" });
  // a file in a mount inside a folder of another mount: every folder down to it opens
  await run(Reveal, { uri: "resource://notes/docs/archive/old.md" });
  await tab.until(() => rows().includes("      old.md"));
  expect(rows()).toEqual([
    ...["notes", "  docs", "    Archive", "      old.md", "    plan.md"],
    ...["cloud", "  Team"],
  ]);
  // Left goes up through the mounts
  await tab.act("explorer", "left");
  await tab.until(() => tab.model("explorer").selected === "resource://notes/docs/archive");
  await click("resource://cloud", "virtual");
  await tab.until(() => !rows().includes("  Team"));
  // its properties say what it is
  await run(Properties, {});
  await tab.until(() => tab.model("properties")?.title === "cloud");
  await run(CollapseAll);
  await tab.until(() => rows().length === 2);
  expect(rows()).toEqual(["notes", "cloud"]);
}, 60_000);

test("the list and a file panel walk the same tree, up to its top", async () => {
  const { run, tab, rows } = await setup();
  await tab.act("explorer", "mode", { mode: "list" });
  await tab.act("explorer", "go", { uri: "resource://cloud/team" });
  await tab.until(() => tab.model("explorer").folder === "resource://cloud/team");
  await tab.act("explorer", "left");
  await tab.until(() => rows().join() === "..,Team");
  await tab.act("explorer", "left");
  await tab.until(() => rows().join() === "notes,cloud");

  const { surfaceId } = await run(NewPanel, { uri: "resource://notes/docs" });
  await tab.until(() => rows(surfaceId).length === 3);
  expect(rows(surfaceId)).toEqual(["..", "Archive", "plan.md"]);
  const labels = () => tab.model(surfaceId).crumbs.map((c: Json) => c.label);
  expect(labels()).toEqual(["All folders", "notes", "docs"]);
  await tab.act(surfaceId, "navigate", { uri: "" });
  await tab.until(() => rows(surfaceId).join() === "cloud,notes"); // sorted, as its columns say
  await tab.act(surfaceId, "open", { uri: "resource://cloud", kind: "virtual" });
  await tab.until(() => rows(surfaceId).join() === "..,Team");
  expect(labels()).toEqual(["All folders", "cloud"]);
}, 60_000);

test("each folder offers the kinds of storage; one is mounted in a folder that leads to another", async () => {
  const { run, tab, rows } = await setup();
  const offered = tab.model("explorer").menu.filter((m: Json) => m.command === MountStorage.id);
  expect(offered.map((m: Json) => m.args.type)).toEqual(
    expect.arrayContaining(["memory", "browser", "folder", "database"]),
  );
  expect(offered[0]).toMatchObject({ when: ["directory", "mount", "virtual"], group: "storage" });
  await run(MountStorage, { type: "memory", values: {}, title: "Drafts", uri: "resource://cloud" });
  await tab.until(() => rows().includes("  Drafts"));
  expect(rows()).toEqual(["notes", "  docs", "cloud", "  Drafts", "  Team"]);
}, 60_000);

test("a storage that does not answer says so in its place, the rest of the tree stays", async () => {
  const { run, tab, rows } = await setup();
  await run(MountStorage, {
    ...{ type: "browser", values: { root: "mine" }, title: "Mine", mountPoint: "mine" },
  });
  const error = () => tab.model("explorer").rows.find((r: Json) => r.kind === "error");
  await tab.until(() => error());
  expect(error()).toMatchObject({ mount: "resource://mine", depth: 1 });
  expect(rows()).toEqual(expect.arrayContaining(["notes", "  docs", "cloud", "Mine"]));
  expect((await run(Reconnect, { uri: "resource://mine" })).status.ok).toBe(false);
  const { surfaceId } = await run(NewPanel, { uri: "resource://mine" });
  await tab.until(() => tab.model(surfaceId)?.error);
  expect(tab.model(surfaceId).error.mount).toBe("resource://mine");

  // the settings list every mount, with the same kinds to mount
  await run(ShowSettings);
  await tab.until(() => tab.model(MOUNTS_VIEW)?.mounts?.length === 4);
  expect(tab.model(MOUNTS_VIEW).mounts.at(-1)).toMatchObject({
    ...{ name: "browser-mine", title: "Mine", mountPoint: "/mine", storage: "browser: mine" },
    icon: "app-window",
  });
  // and say which one does not answer, and why
  const mount = (title: string) =>
    tab.model(MOUNTS_VIEW).mounts.find((m: Json) => m.title === title);
  await tab.until(() => mount("Mine").error);
  expect(tab.model(MOUNTS_VIEW).mounts.filter((m: Json) => m.error)).toHaveLength(1);
  expect(tab.model(MOUNTS_VIEW).labels.silent).toBe("Not connected");
}, 60_000);

test("why a storage does not answer is said in its kind's words, each time it is asked anew", async () => {
  let down = "";
  let asked = 0;
  const kind = {
    ...{ id: "far", title: "Far", icon: "cloud", backend: "far", parameters: [] },
    toSpec: () => ({ backend: "far" }),
    fromSpec: () => ({}),
    describe: () => "far",
    explain: async (texts: Json, _spec: Json, error: string) =>
      texts.t("why", "No answer from far away ({error})", { error: error.split(" #")[0] }),
  };
  const far = defineFragment({
    id: "test.far",
    contributes: [
      provide(StorageTypes, { level: "workspace", create: () => kind as never }) as never,
    ],
  });
  registerFilesBackend("far", () => {
    const files = {
      async *list() {
        asked++;
        if (down) throw new TypeError(`${down} #${asked}`);
        yield* [] as Json[];
      },
      ...{ stats: async () => undefined, exists: async () => false },
    };
    return files as never;
  });
  const app = await testApplication([l10n, workbench, files, explorer, far], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowExplorer);
  await run(ShowSettings);
  await run(Mount, { name: "far", backend: "far" });
  const mount = () => tab.model(MOUNTS_VIEW)?.mounts?.find((m: Json) => m.name === "far");
  await tab.until(() => mount());
  expect(mount().error).toBeUndefined();

  down = "Failed to fetch";
  const why = "No answer from far away (Failed to fetch)";
  expect((await run(Reconnect, { name: "far" })).status).toEqual({ ok: false, error: why });
  await tab.until(() => mount().error === why);
  await tab.until(() =>
    tab.model("explorer").rows.some((r: Json) => r.kind === "error" && r.name === why),
  );
  // the news of it does not ask again
  const once = asked;
  await new Promise((done) => setTimeout(done, 300));
  expect(asked).toBe(once);

  down = "";
  await run(Reconnect, { name: "far" });
  await tab.until(() => !mount().error);

  // lost while the settings were closed: the page that shows the list again asks
  down = "Failed to fetch";
  await tab.act(MOUNTS_VIEW, "check", {});
  await tab.until(() => mount().error === why);
}, 60_000);

test("a storage its kind cannot describe stays in the tree by its backend's name, beside the others", async () => {
  const strict = {
    ...{ id: "strict", title: "Strict", icon: "cloud", backend: "nowhere", parameters: [] },
    toSpec: () => ({ backend: "nowhere" }),
    describe: (spec: Json) => `strict: ${spec.part.name}`,
  };
  const kinds = defineFragment({
    id: "test.strict",
    contributes: [
      provide(StorageTypes, { level: "workspace", create: () => strict as never }) as never,
    ],
  });
  const app = await testApplication([l10n, workbench, files, explorer, kinds], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const tab = new Subscriber("tab", await app.connect());
  await run(ShowExplorer);
  await run(Mount, { name: "bad", backend: "nowhere" });
  await run(MountStorage, memory("Later", "later"));
  const rows = () => (tab.model("explorer")?.rows ?? []) as Json[];
  await tab.until(() => rows().some((r) => r.name === "Later"));
  expect(rows().find((r) => r.name === "bad")?.detail).toContain("nowhere");
});

test("a copy never replaces a storage mounted under the same name", async () => {
  const { run } = await setup();
  await run(WriteFile, { uri: "resource://notes/other/archive/new.md", text: "new" });
  const from = ["resource://notes/other/archive"];
  await expect(
    run(CopyTo, { from, to: "resource://notes/docs", onClash: "replace" }),
  ).rejects.toMatchObject({ code: "move-root" });
  expect((await run(ReadFile, { uri: "resource://notes/docs/archive/old.md" })).text).toBe("old");
});

test("a storage that hangs is given up, and does not hide another that refuses", async () => {
  const mount = (root: string, list: () => AsyncGenerator<never>) => ({
    root,
    require: () => ({ spec: { backend: "none" }, files: { list } }),
  });
  const mounts = [
    // biome-ignore lint/correctness/useYield: it never answers
    mount("resource://hangs", async function* () {
      await new Promise(() => {});
    }),
    // biome-ignore lint/correctness/useYield: it refuses
    mount("resource://refuses", async function* () {
      throw new Error("ECONNREFUSED");
    }),
    mount("resource://answers", async function* () {}),
  ];
  const workspace = { mounts: () => mounts, registry: { match: () => [] } };
  expect(await silent({ workspace } as never, 1000)).toEqual({
    "resource://hangs": "TimeoutError: no answer in 1 s",
    "resource://refuses": "ECONNREFUSED",
  });
});
