// A directory handle's listings, on handles as the browser gives them: the same entries as
// BrowserFilesApi, asked many at a time.

import { BrowserFilesApi } from "@statewalker/webrun-files-browser";
import { expect, test } from "vitest";
import { DirectoryFiles } from "../src/directory-files.js";

type Tree = { [name: string]: Tree | number };

/** A directory handle over `tree` (a number: a file of that size); counts the questions. */
function directory(tree: Tree, asked = { now: 0, most: 0 }, name = "") {
  const handleOf = (key: string, node: Tree | number): FileSystemHandle =>
    typeof node === "number"
      ? ({
          ...{ kind: "file", name: key },
          async getFile() {
            asked.most = Math.max(asked.most, ++asked.now);
            await new Promise((done) => setTimeout(done, 1));
            asked.now--;
            if (node < 0) throw new DOMException("gone", "NotFoundError");
            return { size: node, lastModified: 7 };
          },
        } as unknown as FileSystemHandle)
      : directory(node, asked, key).handle;
  const handle = {
    ...{ kind: "directory", name },
    async *entries() {
      for (const [key, node] of Object.entries(tree)) yield [key, handleOf(key, node)];
    },
    async getDirectoryHandle(key: string) {
      const node = tree[key];
      if (typeof node !== "object") throw new DOMException("none", "NotFoundError");
      return handleOf(key, node);
    },
  } as unknown as FileSystemDirectoryHandle;
  return { handle, asked };
}

const collect = async (files: BrowserFilesApi, path: string, options?: object) => {
  const out: unknown[] = [];
  for await (const e of files.list(path, options)) out.push(e);
  return out;
};

const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`f${i}`, i]));
const tree: Tree = { b: 2, a: { deep: { x: 1 }, y: 3 }, "a.txt": 4, many };

test("the entries are those of BrowserFilesApi, in the same order", async () => {
  const rootHandle = directory(tree).handle;
  const [mine, theirs] = [new DirectoryFiles({ rootHandle }), new BrowserFilesApi({ rootHandle })];
  for (const path of ["/", "/a", "/many", "/none"])
    for (const options of [{}, { recursive: true }, { recursive: true, after: "/a/y" }])
      expect(await collect(mine, path, options), `${path} ${JSON.stringify(options)}`).toEqual(
        await collect(theirs, path, options),
      );
});

test("many files are asked at once; one that went away is left out", async () => {
  const { handle, asked } = directory({ ...many, gone: -1 });
  const found = await collect(new DirectoryFiles({ rootHandle: handle }), "/");
  expect(found).toHaveLength(300);
  expect(asked.most).toBe(64);
});

/** A folder a person picked, as Chrome 159 serves it: nothing is written in a `.git`. */
function picked(tree: Tree = {}, forbids = true) {
  const refuse = () => new DOMException("security policy", "SecurityError");
  const folder = (node: Tree, git = false): FileSystemDirectoryHandle =>
    ({
      kind: "directory",
      async getDirectoryHandle(key: string, { create = false } = {}) {
        const inGit = git || key.toLowerCase() === ".git";
        if (forbids && create && inGit) throw refuse();
        if (create) node[key] ??= {};
        if (node[key] === undefined) throw new DOMException("none", "NotFoundError");
        if (typeof node[key] === "number") throw new DOMException("file", "TypeMismatchError");
        return folder(node[key], inGit);
      },
      async *entries() {
        for (const [key, child] of Object.entries(node))
          yield typeof child === "number"
            ? [
                key,
                {
                  kind: "file",
                  name: key,
                  getFile: async () => ({ size: child, lastModified: 7 }),
                },
              ]
            : [key, folder(child, git || key.toLowerCase() === ".git")];
      },
      async getFileHandle(key: string, { create = false } = {}) {
        if (forbids && create && (git || key.toLowerCase() === ".git")) throw refuse();
        if (create) node[key] ??= 0;
        if (node[key] === undefined) throw new DOMException("none", "NotFoundError");
        if (typeof node[key] !== "number") throw new DOMException("dir", "TypeMismatchError");
        let size = 0;
        return {
          kind: "file",
          name: key,
          getFile: async () => ({
            size: node[key],
            lastModified: 7,
            stream: () => new Blob([new Uint8Array(node[key] as number)]).stream(),
          }),
          createWritable: async () => ({
            write: async (part: Uint8Array) => {
              size += part.length;
            },
            close: async () => {
              node[key] = size;
            },
          }),
        };
      },
      async removeEntry(key: string, { recursive = false } = {}) {
        const child = node[key];
        if (child === undefined) throw new DOMException("none", "NotFoundError");
        if (!recursive && typeof child !== "number" && Object.keys(child).length)
          throw new DOMException("not empty", "InvalidModificationError");
        delete node[key];
      },
    }) as unknown as FileSystemDirectoryHandle;
  return new DirectoryFiles({ rootHandle: folder(tree) });
}

test("a picked folder whose .git the browser protects says so; its other files are written", async () => {
  const tree: Tree = { old: { ".git": { HEAD: 3 } }, "a.txt": 1 };
  const files = picked(tree);
  const bytes = [new Uint8Array(5)];
  const refused = { name: "StorageError", reason: "protected" };
  await expect(files.mkdir("/.git")).rejects.toMatchObject(refused);
  await expect(files.mkdir("/new/.git/objects")).rejects.toMatchObject(refused);
  await expect(files.write("/.git/HEAD", bytes)).rejects.toMatchObject(refused);
  await expect(files.write("/old/.git/HEAD", bytes)).rejects.toMatchObject(refused);
  await expect(files.createExclusive("/old/.git/HEAD.lock", bytes)).rejects.toMatchObject(refused);
  await expect(files.copy("/a.txt", "/old/.git/config")).rejects.toMatchObject(refused);
  expect(tree.old).toEqual({ ".git": { HEAD: 3 } });
  await files.write("/docs/.gitignore", bytes);
  expect(tree.docs).toEqual({ ".gitignore": 5 });
});

test("a folder that can't be moved whole stays where it is, with its .git", async () => {
  const old = { ".git": { HEAD: 3, objects: { a: 9 } }, "a.txt": 1, sub: { b: 2 } };
  const tree: Tree = { old, deep: { inner: { ".git": { HEAD: 4 } } }, plain: { c: 5 }, f: 6, g: 7 };
  const was = structuredClone(tree);
  const files = picked(tree);
  const refused = { name: "StorageError", reason: "protected" };
  await expect(files.move("/old", "/new")).rejects.toMatchObject(refused);
  await expect(files.move("/deep/", "/.trash/1/deep")).rejects.toMatchObject(refused);
  expect(tree).toMatchObject(was);
  expect(tree.new).toBeUndefined();
  expect(await files.move("/plain", "/moved")).toBe(true);
  expect(await files.move("/f", "/g")).toBe(true);
  expect(tree).toMatchObject({ moved: { c: 5 }, g: 6 });
  expect(tree.plain ?? tree.f).toBeUndefined();
  // what was copied is not taken away: a second move of the same folder may have brought it
  const twice: Tree = { a: { x: 1, y: 2 } };
  const two = picked(twice);
  await Promise.allSettled([two.move("/a", "/b"), two.move("/a", "/b")]);
  expect({ ...(twice.a as Tree), ...(twice.b as Tree) }).toEqual({ x: 1, y: 2 });
  // where a .git may be written, it goes along
  const own: Tree = { old: { ".git": { HEAD: 3 }, "a.txt": 1 } };
  expect(await picked(own, false).move("/old", "/new")).toBe(true);
  expect(own).toEqual({ new: { ".git": { HEAD: 3 }, "a.txt": 1 } });
  // a worktree's .git is a file
  const tree2: Tree = { old: { ".git": 3, sub: { ".git": 4 } } };
  await expect(picked(tree2).move("/old", "/new")).rejects.toMatchObject(refused);
  expect(tree2).toEqual({ old: { ".git": 3, sub: { ".git": 4 } } });
  expect(await picked(tree2, false).move("/old", "/new")).toBe(true);
  expect(tree2).toEqual({ new: { ".git": 3, sub: { ".git": 4 } } });
});

/** Has `handle`'s files answer one after the other, `ms` each, as a slow disk does. */
function inTurn(handle: FileSystemDirectoryHandle, ms: number) {
  let line = Promise.resolve();
  const slow = (file: FileSystemFileHandle) => {
    const getFile = file.getFile.bind(file);
    file.getFile = () => {
      line = line.then(() => new Promise((done) => setTimeout(done, ms)));
      return line.then(getFile);
    };
    return file;
  };
  const entriesOf = handle.entries.bind(handle);
  handle.entries = async function* () {
    for await (const [name, entry] of entriesOf())
      yield [name, entry.kind === "file" ? slow(entry as FileSystemFileHandle) : entry];
  } as typeof handle.entries;
  handle.getFileHandle = async (name) => {
    for await (const [key, entry] of handle.entries())
      if (key === name) return entry as FileSystemFileHandle;
    throw new DOMException("none", "NotFoundError");
  };
}

test("a file asked for goes before the sizes of a listing", async () => {
  const { handle } = directory(many);
  inTurn(handle, 5);
  const files = new DirectoryFiles({ rootHandle: handle });
  const listing = collect(files, "/");
  await new Promise((done) => setTimeout(done, 400));
  // the first waits behind what the disk was asked already, the next ones behind a few
  await files.stats("/f1");
  const start = performance.now();
  for (const name of ["/f2", "/f3", "/f4"]) expect((await files.stats(name))?.kind).toBe("file");
  expect(performance.now() - start).toBeLessThan(300);
  expect(await listing).toHaveLength(300);
});

test("a slow disk gives its entries as they are known, and the names first when asked", async () => {
  const sizes = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, i]));
  const { handle } = directory({ ...sizes, z: {} });
  inTurn(handle, 100);
  const files = new DirectoryFiles({ rootHandle: handle });
  const start = performance.now();
  const named = (await collect(files, "/", { namesFirst: true })) as { size?: number }[];
  expect(performance.now() - start).toBeLessThan(800);
  expect(named).toHaveLength(11);
  expect(named[0]).toEqual({ kind: "file", name: "f0", path: "/f0", size: 0, lastModified: 7 });
  expect(named[9]).toEqual({ kind: "file", name: "f9", path: "/f9" });
  // the first entry does not wait for the last
  const again = performance.now();
  for await (const _ of files.list("/")) break;
  expect(performance.now() - again).toBeLessThan(900);
});
