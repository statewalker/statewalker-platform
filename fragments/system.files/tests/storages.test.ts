// Mounting storages by their kinds (statewalker/statewalker-root#1135): the kinds the host offers,
// a mount in any folder with values given or asked for in the form, its configuration changed, its
// secret in the vault alone, and Reconnect. The page that keeps a storage and the vault is played
// here, over its real connection.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, type FilesSpec, provide, type VaultRequest } from "@statewalker/core.sdk";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, ShowWorkbench, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  ConfigureMount,
  ListFiles,
  ListStorageTypes,
  Mount,
  MountStorage,
  Reconnect,
  type StorageType,
  StorageTypes,
  Unmount,
  WriteFile,
} from "../src/api.js";
import { tempDir, testRuntime } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

const files = await fragmentPackage(new URL("..", import.meta.url));

/** A store with an account and a secret: each account its own files, opened only with "right". */
const accounts = new Map<string, MemFilesApi>();
const opened: FilesSpec[] = [];
registerFilesBackend("test-store", (spec) => {
  opened.push(spec);
  if (spec.secret !== "right") throw new Error(`REFUSED ${spec.account}`);
  const kept = accounts.get(String(spec.account)) ?? new MemFilesApi();
  accounts.set(String(spec.account), kept);
  return kept;
});
const store: StorageType = {
  id: "store",
  title: "Test Store",
  icon: "cloud",
  backend: "test-store",
  parameters: [
    { name: "account", label: "Account", required: true, identity: true },
    { name: "secret", label: "Secret", type: "password", required: true },
    { name: "fast", label: "Fast", type: "checkbox", default: true },
  ],
  validate: ({ account }) =>
    account === "nobody" ? { name: "account", message: "Nobody has no store" } : undefined,
  toSpec: ({ account, secret, fast }) => ({ backend: "test-store", account, secret, fast }),
  fromSpec: ({ account, secret, fast }) =>
    ({ account, secret, fast }) as Record<string, string | boolean>,
  describe: ({ account }) => `store: ${account}`,
  explain: async (ctx, _, error) =>
    error.includes("REFUSED") ? ctx.t("x.refused", "The secret is wrong.") : error,
};
const stores = defineFragment({
  id: "test.stores",
  contributes: [
    provide(StorageTypes, { level: "workspace", create: () => store }),
    // of a backend this host does not have
    provide(StorageTypes, {
      level: "workspace",
      create: () => ({ ...store, id: "absent", backend: "absent" }),
    }),
  ],
});

async function runtime(open?: (spec: FilesSpec) => Promise<FilesApi>) {
  const app = await testApplication([l10n, workbench, files, stores], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  // the owner's page: it keeps storages, and the vault (sealed here by turning the text round)
  const flip = (v: unknown) => JSON.stringify(v).split("").reverse().join("");
  servePageFiles(
    (await app.host.connect(app.runtime, "storage")) as never,
    open ?? (async () => new MemFilesApi()),
    {
      answer: async (r: VaultRequest) =>
        (r.op === "seal"
          ? { ...(r.header ? {} : { header: { test: 1 } }), sealed: { flipped: flip(r.value) } }
          : {
              value: JSON.parse(
                (r.sealed as unknown as { flipped: string }).flipped.split("").reverse().join(""),
              ),
            }) as never,
    },
  );
  const vaultKeys = () => app.host.api("profile", "alice", "vaultKeys") as Promise<string[]>;
  return { app, run, vaultKeys };
}

/** Alice's page as far as dialogs go: `next` waits for the dialog after the last one answered. */
async function dialogs(app: Awaited<ReturnType<typeof runtime>>["app"]) {
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  let last = "";
  return async (choice: string, values: object = {}): Promise<Json> => {
    const top = () => tab.model(view)?.dialog;
    await tab.until(() => top() && top().id !== last);
    const dialog = top();
    last = dialog.id;
    await tab.act(view, "answer", { id: dialog.id, choice, values });
    return dialog;
  };
}

const names = async (run: Json, uri: string) =>
  (await run(ListFiles, { uri })).entries.map((e: Json) => e.name).sort();

test("the kinds of storage: the host's own, a page's, a fragment's; none without its backend", async () => {
  const { run } = await runtime();
  const { types } = await run(ListStorageTypes);
  expect(types.map((t: Json) => t.id)).toEqual([
    "memory",
    "browser",
    "folder",
    "store",
    "database",
    "server",
  ]);
  expect(types.find((t: Json) => t.id === "store").parameters).toEqual([
    { name: "account", label: "Account", type: "text", required: true },
    { name: "secret", label: "Secret", type: "password", required: true },
    { name: "fast", label: "Fast", type: "checkbox", required: false, default: true },
  ]);
});

test("a storage in memory is mounted in any folder, twice, and each keeps its files over Reconnect", async () => {
  const { run } = await runtime();
  await run(WriteFile, { uri: "resource://notes/docs/a.md", text: "a" });
  const at = { type: "memory", uri: "resource://notes/docs", values: {} };
  const first = await run(MountStorage, { ...at, title: "Été 1" });
  expect(first).toEqual({
    name: "memory-ete-1",
    title: "Été 1",
    mountPoint: "notes/docs/ete-1",
    uri: "resource://notes/docs/ete-1",
    type: "memory",
    status: { ok: true },
  });
  const second = await run(MountStorage, { ...at, title: "Été 1" });
  expect(second).toMatchObject({ name: "memory-ete-1-2", mountPoint: "notes/docs/ete-1-2" });
  await run(WriteFile, { uri: `${first.uri}/b.md`, text: "b" });
  expect(await run(Reconnect, { name: first.name })).toMatchObject({ status: { ok: true } });
  expect(await names(run, first.uri)).toEqual(["b.md"]);
  expect(await names(run, second.uri)).toEqual([]);
  // the folder's own files are where they were
  expect(await names(run, "resource://notes/docs")).toContain("a.md");
});

test("a store's secret goes to the vault: no spec, no answer holds it; Unmount forgets it", async () => {
  const { app, run, vaultKeys } = await runtime();
  const m = await run(MountStorage, {
    type: "store",
    values: { account: "ann", secret: "right" },
    title: "Ann",
  });
  expect(m).toMatchObject({ mountPoint: "ann", name: "store-ann", status: { ok: true } });
  const { mounts } = await app.call("describe");
  expect(mounts.find((d: Json) => d.name === m.name).files).toEqual({
    backend: "test-store",
    account: "ann",
    secret: "vault:system.files/store-ann.secret",
    fast: true,
    type: "store",
  });
  expect(opened.at(-1)).toMatchObject({ account: "ann", secret: "right" });
  expect(await vaultKeys()).toEqual(["system.files/store-ann.secret"]);
  await run(Unmount, { name: m.name, confirm: false });
  expect(await vaultKeys()).toEqual([]);
});

test("what is wrong is refused before anything is stored", async () => {
  const { run, vaultKeys } = await runtime();
  const mount = (values: object, more: object = {}) =>
    run(MountStorage, { type: "store", values, ...more });
  await expect(mount({ secret: "s" })).rejects.toMatchObject({
    code: "missing-parameter",
    message: "Account is needed",
  });
  await expect(mount({ account: "nobody", secret: "s" })).rejects.toMatchObject({
    code: "bad-parameter",
    message: "Nobody has no store",
  });
  await expect(mount({ account: "a", secret: "s", size: "9" })).rejects.toMatchObject({
    code: "bad-parameter",
  });
  await expect(
    mount({ account: "a", secret: "right" }, { mountPoint: "notes" }),
  ).rejects.toMatchObject({ code: "mount-point-taken" });
  await expect(run(MountStorage, { type: "absent", values: {} })).rejects.toMatchObject({
    code: "no-storage-type",
  });
  await expect(run(MountStorage, { type: "memory" })).rejects.toMatchObject({
    code: "unavailable",
  });
  expect(await vaultKeys()).toEqual([]);
});

test("the form asks for the parameters, again with what is wrong, and never shows a password", async () => {
  const { app, run } = await runtime();
  const answer = await dialogs(app);
  const mounting = run(MountStorage, { type: "store", uri: "resource://notes" });
  const first = await answer("ok", { title: "Bob", folder: "/notes", "parameter.secret": "wrong" });
  expect(first.title).toBe("Mount: Test Store");
  expect(first.inputs.map((i: Json) => [i.name, i.type ?? "text", i.value])).toEqual([
    ["title", "text", ""],
    ["folder", "text", "/notes"],
    ["parameter.account", "text", ""],
    ["parameter.secret", "password", ""],
    ["parameter.fast", "checkbox", true],
  ]);
  const second = await answer("ok", {
    title: "Bob",
    folder: "/Deep/er",
    "parameter.account": "bob",
    "parameter.secret": "",
    "parameter.fast": false,
  });
  expect(second.problem).toBe("Account is needed");
  expect(JSON.stringify(second)).not.toContain("wrong");
  expect(second.inputs[3]).toMatchObject({ placeholder: "Leave empty to keep" });
  const third = await answer("ok", {
    title: "Bob",
    folder: "/deep/er",
    "parameter.account": "bob",
    "parameter.secret": "",
    "parameter.fast": false,
  });
  expect(third.problem).toMatch(/Not a mount point/);
  // it is mounted although it does not answer: its settings can be mended
  const m = await mounting;
  expect(m).toMatchObject({
    mountPoint: "deep/er/bob",
    status: { ok: false, error: "The secret is wrong." },
  });

  // the right secret, through Configure: the stored values come back, but the password
  const configuring = run(ConfigureMount, { uri: m.uri });
  const form = await answer("ok", {
    title: "Bob's",
    mountPoint: "/bobs",
    "parameter.account": "bob",
    "parameter.secret": "right",
    "parameter.fast": false,
  });
  expect(form.inputs.map((i: Json) => i.value)).toEqual(["Bob", "/deep/er/bob", "bob", "", false]);
  expect(await configuring).toMatchObject({
    name: m.name,
    title: "Bob's",
    uri: "resource://bobs",
    status: { ok: true },
  });
  expect(await names(run, "resource://bobs")).toEqual([]);
});

test("another account needs the secret again; the same one keeps it", async () => {
  const { run } = await runtime();
  const { name } = await run(MountStorage, {
    type: "store",
    title: "Cy",
    values: { account: "cy", secret: "right" },
  });
  await expect(run(ConfigureMount, { name, values: { account: "di" } })).rejects.toMatchObject({
    code: "secret-again",
    message: "Another store or account needs its secret again: Secret",
  });
  expect(await run(ConfigureMount, { name, values: { fast: false } })).toMatchObject({
    status: { ok: true },
  });
  expect(opened.at(-1)).toMatchObject({ account: "cy", secret: "right", fast: false });
  expect(await run(ConfigureMount, { name, title: "Cyril" })).toMatchObject({
    title: "Cyril",
    mountPoint: "cy",
  });
});

test("Reconnect opens a storage the page keeps anew, once it can be", async () => {
  let granted = false;
  let opens = 0;
  const { run } = await runtime(async () => {
    opens++;
    if (!granted) throw new Error("no permission");
    return new MemFilesApi();
  });
  const m = await run(MountStorage, {
    type: "browser",
    title: "Mine",
    values: { root: "my files" },
  });
  expect(m).toMatchObject({ name: "browser-mine", status: { ok: false, error: "no permission" } });
  granted = true;
  expect(await run(Reconnect, { uri: m.uri })).toMatchObject({ status: { ok: true } });
  const before = opens;
  await run(ListFiles, { uri: m.uri });
  expect(opens).toBe(before);
  await run(Reconnect, { uri: m.uri });
  expect(opens).toBe(before + 1);
});

test("a mount of before the kinds is configured by its backend's, its files kept", async () => {
  const { app, run } = await runtime();
  const dir = tempDir();
  mkdirSync(join(dir, "sub"));
  writeFileSync(join(dir, "x.txt"), "x");
  await run(Mount, { name: "disk", backend: "node", root: dir });
  expect(
    await run(ConfigureMount, { name: "disk", values: { root: join(dir, "sub") } }),
  ).toMatchObject({ type: "server", status: { ok: true } });
  expect(await names(run, "resource://disk")).toEqual([]);
  // the runtime's own database, declared by its name alone, is only renamed
  await run(WriteFile, { uri: "resource://notes/a.md", text: "a" });
  await run(ConfigureMount, { name: "notes", title: "My notes", mountPoint: "/mine" });
  expect(await names(run, "resource://mine")).toEqual(["a.md"]);
  const { mounts } = await app.call("describe");
  expect(mounts.find((d: Json) => d.name === "notes")).toEqual({
    name: "notes",
    title: "My notes",
    mountPoint: "mine",
  });
});

test("a browser folder keeps its name when only the title changes, however it was written", async () => {
  const { app, run } = await runtime();
  const specOf = async (name: string) =>
    (await app.call("describe")).mounts.find((d: Json) => d.name === name).files;
  await run(Mount, { name: "one", backend: "page-opfs", root: "my files" });
  await run(Mount, { name: "two", backend: "page-opfs" });
  for (const name of ["one", "two"]) await run(ConfigureMount, { name, title: "Renamed" });
  expect((await specOf("one")).root).toBe("my files");
  expect(await specOf("two")).not.toHaveProperty("root");
  await run(ConfigureMount, { name: "one", values: { root: "other files" } });
  expect((await specOf("one")).root).toBe("other-files");
});

test("a mount of the owner's this runtime does not show keeps its name and its secret", async () => {
  const { app, run, vaultKeys } = await runtime();
  const hidden = { name: "store-ann", mountPoint: "notes", files: { backend: "test-store" } };
  // mounted in another runtime of theirs since this one woke
  await run(ListStorageTypes);
  await app.host.api("profile", "alice", "setSetting", "runtime/mounts", [hidden]);
  const values = { account: "ann", secret: "right" };
  const m = await run(MountStorage, { type: "store", title: "Ann", values });
  expect(m.name).toBe("store-ann-2");
  expect(await vaultKeys()).toEqual(["system.files/store-ann-2.secret"]);
  const stored = (await app.host.api("profile", "alice", "getSetting", "runtime/mounts")) as Json[];
  expect(stored.map((d) => d.name)).toEqual(["store-ann", "store-ann-2"]);
  await expect(run(Mount, { name: "store-ann", backend: "page-opfs" })).rejects.toThrow(/mounted/);
});

test("a folder of the server the runtime itself declares gets another one", async () => {
  const [a, b] = [tempDir(), tempDir()];
  writeFileSync(join(b, "b.txt"), "b");
  const { h, run } = await testRuntime({
    mounts: [{ name: "disk", files: { backend: "node", root: a } }],
  });
  const change = { name: "disk", values: { root: b } };
  // the owner's word, as for any storage outside the runtime
  await expect(run(ConfigureMount, change)).rejects.toThrow();
  await run(ConfigureMount, change, await h.login("alice"));
  const { entries } = await run(ListFiles, { uri: "resource://disk" });
  expect(entries.map((e) => e.name)).toEqual(["b.txt"]);
});

test("how a mount went is told to who asked for it, not to the others", async () => {
  const { app, run } = await runtime();
  const alice = new Subscriber("alice", await app.connect());
  await run(ShowWorkbench);
  await run(MountStorage, { type: "memory", title: "Payroll", values: {} });
  const notes = (view: string) => (alice.model(view)?.notifications ?? []) as Json[];
  await alice.until(() => notes(dialogsView("alice")).length === 1);
  expect(notes(dialogsView("alice"))[0].message).toContain("Payroll");
  expect(notes(WORKBENCH_VIEW)).toEqual([]);
});
