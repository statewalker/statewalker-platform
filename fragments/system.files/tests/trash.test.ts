// The trash (statewalker-platform#902): what is deleted comes back with its content to its place, by
// Undo, from the list or after a sleep; who may not see or change that place neither sees nor gets it;
// nothing else finds what is in it; and it goes for good after thirty days, or when it is emptied.

import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Subscriber, serverInstance } from "@statewalker/core.host/testing";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  CopyTo,
  Delete,
  DeleteForGood,
  EmptyTrash,
  FindFiles,
  ListFiles,
  ListTrash,
  Mount,
  Move,
  NewFolder,
  ReadFile,
  RestoreFromTrash,
  ShowTrash,
  StatFile,
  TRASH,
  Unmount,
  WriteFile,
} from "../src/api.js";
import { server } from "../src/server.js";
import { RT, tempDir, testRuntime, until } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's data is any JSON
type Json = any;
const DAY = 24 * 60 * 60_000;
const A = "resource://notes/docs/a.md";

async function seeded(o: Parameters<typeof testRuntime>[0] = {}) {
  const its = await testRuntime(o);
  const write = (uri: string, text: string) => its.run(WriteFile, { uri, text });
  await write(A, "one");
  await write("resource://notes/docs/deep/b #1.md", "two");
  const text = async (uri: string) => (await its.run(ReadFile, { uri })).text;
  const exists = async (uri: string) => (await its.run(StatFile, { uri })).exists;
  const gone = async () => (await its.run(ListTrash, {})).entries;
  return { ...its, write, text, exists, gone };
}

test("Delete asks: to the trash, for good, or not at all", async () => {
  const { h, run, exists, gone } = await seeded();
  const tab = new Subscriber("tab", h.connect(RT) as never);
  await run(ShowWorkbench, {});
  const choose = async (choice: string) => {
    const done = run(Delete, { uri: A }) as Promise<Json>;
    await tab.until(() => tab.model("workbench")?.dialog);
    const { id, title, choices } = tab.model("workbench").dialog;
    expect(title).toBe("Delete a.md?");
    expect(choices.map((c: Json) => [c.label, c.variant])).toEqual([
      ["Delete", "primary"],
      ["Delete for Good", "destructive"],
      ["Cancel", undefined],
    ]);
    await tab.act("workbench", "answer", { id, choice, values: {} });
    const said = await done;
    await tab.until(() => !tab.model("workbench")?.dialog);
    return said;
  };
  expect(await choose("cancel")).toEqual({ cancelled: true });
  expect(await exists(A)).toBe(true);
  const { trashed } = await choose("delete");
  expect(trashed).toHaveLength(1);
  expect(await gone()).toHaveLength(1);
  await run(RestoreFromTrash, { refs: trashed });
  expect(await choose("for-good")).toEqual({ deleted: [A] });
  expect(await exists(A)).toBe(false);
  expect(await gone()).toEqual([]);
});

test("a deleted file comes back by Undo; a folder with all that is in it", async () => {
  const { h, run, text, exists, gone } = await seeded();
  const tab = new Subscriber("tab", h.connect(RT) as never);
  const alice = await h.login("alice");
  await run(ShowWorkbench, {});
  const undo = async (said: string) => {
    const box = dialogsView("alice");
    const notice = () => tab.model(box)?.notifications?.find((n: Json) => n.message === said);
    await tab.until(() => notice());
    const [{ label, command, args }] = notice().actions;
    expect(label).toBe("Undo");
    await tab.act(box, "run", { command, args });
  };
  const done = (await run(Delete, { uri: A, confirm: false }, alice)) as Json;
  expect(done).toEqual({ deleted: [A], trashed: [expect.stringMatching(/@notes$/)] });
  expect(await exists(A)).toBe(false);
  expect(await gone()).toMatchObject([
    { ref: done.trashed[0], uri: A, kind: "file", size: 3, by: "alice" },
  ]);
  await undo("Moved to the trash: a.md");
  await until(() => exists(A), Boolean);
  expect(await text(A)).toBe("one");
  expect(await gone()).toEqual([]);

  await run(Delete, { uris: ["resource://notes/docs"], confirm: false }, alice);
  expect(await gone()).toMatchObject([
    { uri: "resource://notes/docs", kind: "directory", size: 6 },
  ]);
  await undo("Moved to the trash: docs");
  await until(() => exists(A), Boolean);
  expect(await text("resource://notes/docs/deep/b #1.md")).toBe("two");
});

test("a place taken meanwhile is left alone, and a folder that went is made again", async () => {
  const { run, write, text, gone } = await seeded();
  await run(Delete, { uri: A, confirm: false });
  await write(A, "another");
  const [{ ref = "" } = {}] = await gone();
  expect(await run(RestoreFromTrash, { refs: [ref] })).toEqual({
    restored: ["resource://notes/docs/a copy.md"],
  });
  expect(await text(A)).toBe("another");
  await expect(run(RestoreFromTrash, { refs: [ref] })).rejects.toMatchObject({
    code: "not-in-trash",
  });
  await run(Delete, { uri: "resource://notes/docs/deep/b #1.md", confirm: false });
  await run(DeleteForGood, { uri: "resource://notes/docs", confirm: false });
  const [last] = await gone();
  await run(RestoreFromTrash, { refs: [last?.ref ?? ""] });
  expect(await text("resource://notes/docs/deep/b #1.md")).toBe("two");
});

test("where another storage is mounted over its place, it does not come back into that one's paths", async () => {
  const { run, write, text, gone } = await seeded();
  await write("resource://notes/a.md", "precious");
  await run(Delete, { uri: A, confirm: false });
  await run(Mount, { name: "inner", mountPoint: "/notes/docs", backend: "memory" });
  const [{ ref = "" } = {}] = await gone();
  await expect(run(RestoreFromTrash, { refs: [ref] })).rejects.toMatchObject({ code: "covered" });
  expect(await text("resource://notes/a.md")).toBe("precious");
  await run(Unmount, { name: "inner", confirm: false });
  await run(RestoreFromTrash, { refs: [ref] });
  expect(await text(A)).toBe("one");
});

test("a folder is not put beside another where a rule names something in it", async () => {
  const { h, run, api, request, write, gone } = await seeded();
  const S = "resource://notes/docs/deep/s.md";
  await write(S, "secret");
  await api("share", "bob", "editor");
  const bob = await h.login("bob");
  for (const mode of ["hidden", "read"]) {
    await api("setRules", [{ path: S, mode, user: "bob" }]);
    await run(Delete, { uri: "resource://notes/docs", confirm: false });
    await request(NewFolder, { uri: "resource://notes", name: "docs" }, bob);
    const [{ ref = "" } = {}] = await gone();
    await expect(run(RestoreFromTrash, { refs: [ref] }), mode).rejects.toMatchObject({
      code: "taken",
    });
    await run(DeleteForGood, { uri: "resource://notes/docs", confirm: false });
    await run(RestoreFromTrash, { refs: [ref] });
  }
  // the same for a file that a person may only read
  await run(Delete, { uri: S, confirm: false });
  await write(S, "new");
  const [{ ref = "" } = {}] = await gone();
  await expect(run(RestoreFromTrash, { refs: [ref] })).rejects.toMatchObject({ code: "taken" });
});

/** What the next move of the storage "test-lost" does instead of its own. */
let lost: ((move: () => Promise<boolean>) => Promise<boolean>) | undefined;
registerFilesBackend("test-lost", () => {
  const kept = new MemFilesApi();
  const move = kept.move.bind(kept);
  kept.move = (from, to) => {
    const instead = lost;
    lost = undefined;
    return instead ? instead(() => move(from, to)) : move(from, to);
  };
  return kept;
});

test("a move whose answer gets lost erases nothing", async () => {
  const mounts = [{ name: "notes", files: { backend: "test-lost" } }];
  const { run, text, exists, gone } = await seeded({ mounts: mounts as never });
  // done, and then the connection goes
  lost = async (move) => {
    await move();
    throw new Error("Network connection lost");
  };
  const done = (await run(Delete, { uri: "resource://notes/docs", confirm: false })) as Json;
  expect(done.trashed).toHaveLength(1);
  await run(RestoreFromTrash, { refs: done.trashed });
  expect(await text(A)).toBe("one");
  // it goes on after we were told that it failed
  let later: (() => Promise<boolean>) | undefined;
  lost = async (move) => {
    later = move;
    throw new Error("The page did not answer in time");
  };
  await run(Delete, { uri: A, confirm: false }).catch(() => {});
  expect(await exists(A)).toBe(true);
  expect(await gone()).toEqual([]);
  await later?.();
  const [{ ref = "" } = {}] = await gone();
  await run(RestoreFromTrash, { refs: [ref] });
  expect(await text(A)).toBe("one");
});

test("nobody reaches the folder of the trash, and the files that are listed or found leave it out", async () => {
  const { h, run, request, gone } = await seeded();
  const alice = await h.login("alice");
  await run(Delete, { uri: A, confirm: false });
  const [{ ref = "" } = {}] = await gone();
  const inside = `resource://notes/${TRASH}/${ref.split("@")[0]}/file/a.md`;
  expect((await request(ReadFile, { uri: inside }, alice)).status).toBe(404);
  expect((await request(Move, { from: inside, to: A }, alice)).status).toBe(404);
  const names = (await request(ListFiles, { uri: "resource://notes" }, alice)).value as Json;
  expect(names.entries.map((e: Json) => e.name)).toEqual(["docs"]);
  expect(JSON.stringify((await request(FindFiles, {}, alice)).value)).not.toContain(TRASH);
});

test("the rules of where it was hold in the trash: who sees it, who restores it, who erases it", async () => {
  const { h, run, api, request, write, gone, exists } = await seeded();
  await write("resource://notes/secret/key.md", "S");
  await write("resource://notes/plans/p.md", "P");
  await write("resource://notes/mixed/open.md", "O");
  await write("resource://notes/mixed/locked.md", "L");
  await api("share", "bob", "editor");
  await api("setRules", [
    { path: "resource://notes/secret", mode: "hidden", user: "bob" },
    { path: "resource://notes/plans", mode: "read", user: "bob" },
    { path: "resource://notes/mixed/locked.md", mode: "read", user: "bob" },
  ]);
  const bob = await h.login("bob");
  for (const name of ["secret", "plans", "mixed", "docs"])
    await run(Delete, { uri: `resource://notes/${name}`, confirm: false });
  const ref = Object.fromEntries((await gone()).map((e) => [e.uri.slice(17), e.ref]));
  const seen = (await request(ListTrash, {}, bob)).value as Json;
  expect(seen.entries.map((e: Json) => e.uri.slice(17)).sort()).toEqual(["docs", "mixed", "plans"]);
  const tries = async (name: string) => [
    (await request(RestoreFromTrash, { refs: [ref[name] ?? ""] }, bob)).status,
    (await request(EmptyTrash, { refs: [ref[name] ?? ""], confirm: false }, bob)).status,
  ];
  for (const name of ["secret", "plans", "mixed"])
    for (const status of await tries(name)) expect(status, name).toBeGreaterThanOrEqual(400);
  // all that he may change, and nothing else
  expect((await request(EmptyTrash, { confirm: false }, bob)).value).toEqual({ erased: 1 });
  expect((await gone()).map((e) => e.uri.slice(17)).sort()).toEqual(["mixed", "plans", "secret"]);
  await run(RestoreFromTrash, { refs: [ref.secret ?? ""] });
  expect((await request(ReadFile, { uri: "resource://notes/secret/key.md" }, bob)).status).toBe(
    404,
  );
  // a name that no rule hides would show it
  await api("setRules", [{ path: "resource://notes/plans/p.md", mode: "hidden", user: "bob" }]);
  await run(RestoreFromTrash, { refs: [ref.plans ?? ""] });
  await run(Delete, { uri: "resource://notes/plans/p.md", confirm: false });
  await write("resource://notes/plans/p.md", "new");
  const again = (await gone()).find((e) => e.uri.endsWith("p.md"));
  await expect(run(RestoreFromTrash, { refs: [again?.ref ?? ""] })).rejects.toMatchObject({
    code: "taken",
  });
  expect(await exists("resource://notes/plans/p copy.md")).toBe(false);
  // who only reads erases nothing
  await api("share", "carol", "viewer");
  const carol = await h.login("carol");
  expect((await request(EmptyTrash, { confirm: false }, carol)).status).toBe(403);
});

test("for good: a person is asked, and an agent's word is not enough", async () => {
  const { h, run, request, exists, gone } = await seeded();
  await expect(run(DeleteForGood, { uri: A })).rejects.toMatchObject({
    code: "unavailable",
  });
  const agent = asAgent(await h.login("alice"), "assistant");
  const tried = await request(DeleteForGood, { uri: A, confirm: false }, agent);
  expect(tried.status).toBeGreaterThanOrEqual(400);
  expect(await exists(A)).toBe(true);
  // nor for the trash, where no policy asks about agents' calls
  expect((await request(Delete, { uri: A, confirm: false }, agent)).status).toBe(422);
  expect((await request(Delete, { uri: A }, agent)).status).toBe(422);
  expect(await exists(A)).toBe(true);
  await run(Delete, { uri: A, confirm: false });
  expect(await gone()).toHaveLength(1);
  await expect(run(EmptyTrash, {})).rejects.toMatchObject({ code: "unavailable" });
  expect(await run(EmptyTrash, { confirm: false })).toEqual({ erased: 1 });
  expect(await gone()).toEqual([]);
});

test("the view lists what can come back, and restores it", async () => {
  const { h, run, exists } = await seeded();
  const tab = new Subscriber("tab", h.connect(RT) as never);
  const { surfaceId } = await run(ShowTrash, {});
  await tab.until(() => tab.model(surfaceId)?.intro);
  expect(tab.model(surfaceId)).toMatchObject({
    intro: "The trash is empty. Files, folders and notes that you delete stay here for 30 days.",
    rows: [],
    all: [],
  });
  await run(Delete, { uri: A, confirm: false });
  await tab.until(() => tab.model(surfaceId).rows.length === 1);
  const [row] = tab.model(surfaceId).rows;
  expect(row).toMatchObject({ name: "a.md", where: "From /notes/docs" });
  expect(row.when).toMatch(/3 bytes, 30 days left$/);
  await tab.act(surfaceId, "go", { go: row.buttons[0].go, ref: row.buttons[0].ref });
  await tab.until(() => tab.model(surfaceId).rows.length === 0);
  expect(await exists(A)).toBe(true);
});

test("after thirty days it is gone, in a folder of the disk too", async () => {
  const root = tempDir("trash-");
  const mounts = [{ name: "notes", files: { backend: "node", root } }];
  const { run, api, gone } = await seeded({ mounts: mounts as never });
  await run(Delete, { uri: A, confirm: false });
  await run(NewFolder, { uri: "resource://notes", name: "kept" });
  const trash = join(root, TRASH);
  // git, another one too, leaves the folder out
  expect(readFileSync(join(trash, ".gitignore"), "utf8")).toBe("*\n");
  const [id = ""] = readdirSync(trash).filter((n) => n !== ".gitignore");
  const old = `${(Date.now() - 31 * DAY).toString(36)}-${id.split("-")[1]}`;
  renameSync(join(trash, id), join(trash, old));
  expect(await gone()).toEqual([]);
  // what leads out of the storage, or is not ours, is no entry
  const evil = `${Date.now().toString(36)}-0123abcd`;
  mkdirSync(join(trash, evil, "file"), { recursive: true });
  writeFileSync(
    join(trash, evil, "info.json"),
    JSON.stringify({ path: "/../../x.md", kind: "file", at: 0, size: 0 }),
  );
  expect(await gone()).toEqual([]);
  const wait = await api("objectCall", "system.files", "trash", [RT]).catch((e: Error) => e);
  expect(typeof wait === "number" && wait > 29 * DAY, String(wait)).toBe(true);
  expect(readdirSync(trash).sort()).toEqual([".gitignore", evil].sort());
});

test("the instance's alarm comes for the first to go, and again for the rest", async () => {
  const one = serverInstance(server as never) as Json;
  const now = Date.now();
  await one.call("wakeForTrash", now + 2000);
  await one.call("wakeForTrash", now + 9000);
  expect(one.alarm()).toBe(now + 2000);
  // nobody answers here: it is tried again
  await one.call("alarm");
  expect(one.alarm()).toBeGreaterThan(now + 30 * 60_000);
});

test("an agent replaces files only once their person agreed", async () => {
  const { h, run, request, write, text } = await seeded();
  const other = "resource://notes/new/a.md";
  await write(other, "new");
  const agent = asAgent(await h.login("alice"), "assistant");
  const args = { from: [other], to: "resource://notes/docs", onClash: "replace" as const };
  expect((await request(CopyTo, args, agent)).status).toBe(422);
  expect(await text(A)).toBe("one");
  const tab = new Subscriber("tab", await h.connectWith(await h.login("alice"), RT));
  await run(ShowWorkbench, {}, await h.login("alice"));
  const view = dialogsView("alice");
  for (const [choice, status, now] of [
    ["cancel", 422, "one"],
    ["yes", 200, "new"],
  ] as const) {
    const done = request(CopyTo, args, agent);
    await tab.until(() => tab.model(view)?.dialog?.message?.includes("replace: a.md"));
    await tab.act(view, "answer", { id: tab.model(view).dialog.id, choice });
    expect((await done).status).toBe(status);
    expect(await text(A)).toBe(now);
  }
  // the person's own call says it with its argument
  await write(other, "newer");
  await run(CopyTo, args);
  expect(await text(A)).toBe("newer");
});
