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
