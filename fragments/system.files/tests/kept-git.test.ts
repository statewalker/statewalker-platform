// A picked folder with the `.git`s kept for it laid over: what is done through it leaves the same
// files as in a storage that holds them itself.

import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { newFilesRpcClient, newFilesRpcServer } from "@statewalker/webrun-files-rpc";
import { expect, test } from "vitest";
import { adoptGit, WithKeptGit } from "../src/kept-git.js";

const bytes = (text: string) => [new TextEncoder().encode(text)];
const through = (fs: FilesApi) => newFilesRpcClient({ rpc: newFilesRpcServer({ fs }) });

/** The picked folder: a `.git` in it takes nothing. */
class Picked extends MemFilesApi {
  refusing = true;
  override async mkdir(path: string) {
    this.#check(path);
    return super.mkdir(path);
  }
  override async write(...args: Parameters<MemFilesApi["write"]>) {
    this.#check(args[0]);
    return super.write(...args);
  }
  #check(path: string) {
    if (this.refusing && path.split("/").includes(".git")) throw new Error("refused");
  }
}

function storages() {
  const [folder, kept, plain] = [new Picked(), new MemFilesApi(), new MemFilesApi()];
  return { folder, kept, plain, files: new WithKeptGit(through(folder), through(kept)) };
}

async function all(files: FilesApi, at = "/", options: object = { recursive: true }) {
  const out: string[] = [];
  for await (const e of files.list(at, options)) out.push(`${e.kind} ${e.path}`);
  return out;
}

async function textOf(files: FilesApi, path: string) {
  let text = "";
  for await (const part of files.read(path)) text += new TextDecoder().decode(part);
  return text;
}

test("files, listings, moves, copies and removals are those of one storage", async () => {
  const { files, plain, folder } = storages();
  const both = async <T>(act: (on: FilesApi) => Promise<T>) => {
    const [mine, theirs] = [await act(files), await act(plain)];
    expect(mine).toEqual(theirs);
    for (const [at, options] of [
      ["/", { recursive: true }],
      ["/", {}],
      ["/a", {}],
      ["/a", { recursive: true, after: "/a/.git/b" }],
      ["/a/.git", {}],
    ] as const)
      expect(await all(files, at, options), `${at} ${JSON.stringify(options)}`).toEqual(
        await all(plain, at, options),
      );
  };
  await both((on) => on.write("/a/x.md", bytes("x")));
  await both((on) => on.write("/a/.git/HEAD", bytes("main")));
  await both((on) => on.mkdir("/a/.git/objects"));
  await both((on) => on.write("/a/deep/y.md", bytes("y")));
  await both((on) => on.write("/a/deep/.git/HEAD", bytes("deep")));
  await both((on) => on.write("/a!b", bytes("sorts between")));
  await both((on) => on.stats("/a/.git").then((s) => s?.kind));
  await both((on) => on.exists("/b/.git/HEAD"));
  await both((on) => on.copy("/a", "/c"));
  await both((on) => on.move("/a", "/b"));
  await both((on) => textOf(on, "/b/deep/.git/HEAD"));
  await both((on) => on.move("/b/deep", "/.trash/1/file/deep"));
  await both((on) => on.move("/.trash/1/file/deep", "/a"));
  await both((on) => on.move("/a/.git", "/a/old"));
  await both((on) => textOf(on, "/a/old/HEAD"));
  await both((on) => on.remove("/c"));
  await both((on) => on.remove("/b/.git"));
  await both((on) => on.remove("/none"));
  expect((await all(folder)).some((e) => e.includes(".git"))).toBe(false);
});

test("a .git of the folder's own is read, a kept one goes before it", async () => {
  const { files, folder, kept } = storages();
  folder.refusing = false;
  await folder.write("/p/.git/HEAD", bytes("own"));
  folder.refusing = true;
  expect(await textOf(files, "/p/.git/HEAD")).toBe("own");
  await expect(files.write("/p/.git/HEAD", bytes("new"))).rejects.toThrow("refused");
  expect(await all(files, "/p")).toEqual(["directory /p/.git", "file /p/.git/HEAD"]);
  await kept.write("/p/.git/config", bytes("kept"));
  const again = new WithKeptGit(through(folder), through(kept));
  expect(await all(again, "/p")).toEqual(["directory /p/.git", "file /p/.git/config"]);
});

test("a folder gone outside is not listed by its history, which no other folder takes", async () => {
  const { files, folder, kept } = storages();
  await files.write("/a/.git/HEAD", bytes("a"));
  await files.write("/b/x.md", bytes("x"));
  await folder.remove("/a");
  expect(await all(files)).toEqual(["directory /b", "file /b/x.md"]);
  expect(await files.move("/b", "/a")).toBe(true);
  expect(await files.exists("/a/.git")).toBe(false);
  // set aside, not lost
  expect((await all(kept)).filter((e) => e.endsWith("/a/.git/HEAD"))).toHaveLength(1);
});

test("a move whose answer came too late is followed once it is done", async () => {
  const { files, folder, kept } = storages();
  await files.write("/notes/a.md", bytes("a"));
  await files.write("/notes/.git/HEAD", bytes("notes"));
  const move = folder.move.bind(folder);
  // done, and not told
  folder.move = async (from, to) => {
    await move(from, to);
    throw new Error("The page did not answer");
  };
  await expect(files.move("/notes", "/papers")).rejects.toThrow("did not answer");
  folder.move = move;
  expect(await textOf(files, "/papers/.git/HEAD")).toBe("notes");
  // given up before it is done, by a runtime that stopped since; another one undoes it
  folder.move = async () => {
    throw new Error("The page did not answer");
  };
  await expect(files.move("/papers", "/notes")).rejects.toThrow("did not answer");
  folder.move = move;
  expect(await textOf(files, "/papers/.git/HEAD")).toBe("notes");
  await move("/papers", "/notes");
  const later = new WithKeptGit(through(folder), through(kept));
  expect(await later.move("/notes", "/papers")).toBe(true);
  expect(await textOf(later, "/papers/.git/HEAD")).toBe("notes");
  expect((await all(kept)).filter((e) => e.includes("moving-git/"))).toEqual([]);
});

test("a folder copied onto a repository leaves it one", async () => {
  const { files } = storages();
  await files.write("/notes/.git/HEAD", bytes("notes"));
  await files.write("/template/b.md", bytes("b"));
  await files.copy("/template", "/notes");
  expect(await textOf(files, "/notes/.git/HEAD")).toBe("notes");
  expect(await textOf(files, "/notes/b.md")).toBe("b");
});

test("another mount of the same folder may have the history follow first", async () => {
  const { files, folder, kept } = storages();
  await files.write("/notes/.git/HEAD", bytes("notes"));
  await files.write("/notes/a.md", bytes("a"));
  const other = new WithKeptGit(through(folder), through(kept));
  const move = folder.move.bind(folder);
  folder.move = async (from, to) => {
    const moved = await move(from, to);
    expect(await textOf(other, "/papers/.git/HEAD")).toBe("notes");
    return moved;
  };
  expect(await files.move("/notes", "/papers")).toBe(true);
  expect(await textOf(files, "/papers/.git/HEAD")).toBe("notes");
});

test("a history is copied whole, or not at all, and onto no other one", async () => {
  const [from, to] = [new MemFilesApi(), new MemFilesApi()];
  await from.write("/notes/.git/HEAD", bytes("main"));
  await from.write("/notes/.git/refs/heads/main", bytes("1"));
  // as the database's: a move replaces what is there
  const move = to.move.bind(to);
  to.move = async (source, target) => {
    await to.remove(target);
    return move(source, target);
  };
  const write = to.write.bind(to);
  to.write = async (path, content) => {
    if (path.endsWith("/main")) throw new Error("full");
    return write(path, content);
  };
  await expect(adoptGit(from, to, "/notes/.git")).rejects.toThrow("full");
  expect((await all(to)).filter((e) => e.startsWith("file"))).toEqual([]);
  expect(await to.exists("/notes/.git")).toBe(false);
  to.write = write;
  expect(await adoptGit(from, to, "/notes/.git")).toBe(true);
  expect(await textOf(to, "/notes/.git/refs/heads/main")).toBe("1");
  await to.write("/notes/.git/HEAD", bytes("own"));
  expect(await adoptGit(from, to, "/notes/.git")).toBe(false);
  expect(await textOf(to, "/notes/.git/HEAD")).toBe("own");
  // one whose last step fails leaves its place free
  await to.remove("/notes");
  const replacing = to.move;
  to.move = async () => {
    throw new Error("gone");
  };
  await expect(adoptGit(from, to, "/notes/.git")).rejects.toThrow("gone");
  expect(await to.exists("/notes/.git")).toBe(false);
  to.move = replacing;
  // and so does one that stopped there
  await write("/notes/.git", []);
  expect(await new WithKeptGit(through(new Picked()), through(to)).exists("/notes/.git")).toBe(
    false,
  );
  expect(await adoptGit(from, to, "/notes/.git")).toBe(true);
  // one made while the other is copied
  await to.remove("/notes");
  to.write = async (path, content) => {
    await write(path, content);
    await write("/notes/.git/HEAD", bytes("own"));
  };
  expect(await adoptGit(from, to, "/notes/.git")).toBe(false);
  expect(await textOf(to, "/notes/.git/HEAD")).toBe("own");
});
