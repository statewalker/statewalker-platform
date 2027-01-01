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
function picked(tree: Tree = {}) {
  const refuse = () => new DOMException("security policy", "SecurityError");
  const folder = (node: Tree, git = false): FileSystemDirectoryHandle =>
    ({
      kind: "directory",
      async getDirectoryHandle(key: string, { create = false } = {}) {
        const inGit = git || key.toLowerCase() === ".git";
        if (create && inGit) throw refuse();
        if (create) node[key] ??= {};
        if (node[key] === undefined) throw new DOMException("none", "NotFoundError");
        if (typeof node[key] === "number") throw new DOMException("file", "TypeMismatchError");
        return folder(node[key], inGit);
      },
      async getFileHandle(key: string, { create = false } = {}) {
        if (create && (git || key.toLowerCase() === ".git")) throw refuse();
        if (create) node[key] ??= 0;
        if (node[key] === undefined) throw new DOMException("none", "NotFoundError");
        if (typeof node[key] !== "number") throw new DOMException("dir", "TypeMismatchError");
        return {
          getFile: async () => ({ size: node[key], lastModified: 7 }),
          createWritable: async () => ({
            write: async (part: Uint8Array) => {
              node[key] = part.length;
            },
            close: async () => {},
          }),
        };
      },
      async removeEntry(key: string) {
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
