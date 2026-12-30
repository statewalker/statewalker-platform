// The way from the server part to the project's files, by the calls it takes: each goes to the
// runtime half and back.

import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { newFilesRpcServer } from "@statewalker/webrun-files-rpc";
import { expect, test } from "vitest";
import type { Ask } from "../src/halves.js";
import { BLOCK, bytesOf, lentFiles } from "../src/lent-files.js";
import { listedOnce } from "../src/listing.js";
import { perform } from "../src/repositories.js";
import { projectOn } from "./joined.js";

/** `files` lent as the runtime half lends them, and the calls made: `files.<method>`, `read`, … */
function lent(files: FilesApi) {
  const calls: string[] = [];
  const rpc = newFilesRpcServer({ fs: files });
  const ask: Ask = async (op, ...args) => {
    calls.push(op === "files" ? `files.${args[0]}` : op);
    const [first, ...rest] = structuredClone(args) as [string, ...unknown[]];
    if (op === "read") return bytesOf(files, first, rest[0] as number, rest[1] as number);
    if (op === "write") return files.write(first, rest[0] as Uint8Array[]);
    return (rpc as unknown as Record<string, (...a: unknown[]) => unknown>)[first]?.(
      ...(rest[0] as unknown[]),
    );
  };
  return { calls, files: lentFiles(ask) };
}
const bytes = (length: number, seed = 1) =>
  Uint8Array.from({ length }, (_, i) => (i * 31 + (i >> 8) * seed) % 251);
const read = async (files: FilesApi, path: string, start?: number, length?: number) =>
  Buffer.concat(await Array.fromAsync(files.read(path, { start, length })));
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

test("a small file is read, and written, in one call; a larger one streams", async () => {
  const mem = new MemFilesApi();
  const { files, calls } = lent(mem);
  await files.write("/a.txt", [bytes(10), bytes(20)]);
  expect((await read(mem, "/a.txt")).length).toBe(30);
  expect(same(await read(files, "/a.txt"), await read(mem, "/a.txt"))).toBe(true);
  expect(same(await read(files, "/a.txt", 5, 10), await read(mem, "/a.txt", 5, 10))).toBe(true);
  expect((await read(files, "/none")).length).toBe(0);
  await files.write("/empty", []);
  expect((await mem.stats("/empty"))?.kind).toBe("file");
  expect(calls).toEqual(["write", "read", "read", "read", "write"]);

  for (const size of [BLOCK - 1, BLOCK, BLOCK + 1, 3 * BLOCK + 7]) {
    const big = bytes(size);
    // in parts, whose memory the writer uses again
    const part = new Uint8Array(100_000);
    await files.write(
      "/big",
      (async function* () {
        for (let at = 0; at < size; at += part.length) {
          const its = big.subarray(at, at + part.length);
          part.set(its);
          yield part.subarray(0, its.length);
        }
      })(),
    );
    expect(same(await read(mem, "/big"), big)).toBe(true);
    expect(same(await read(files, "/big"), big)).toBe(true);
  }
  expect(calls).toContain("files.writeChunk");
  expect(calls).toContain("files.readChunk");
});

test("a write whose content fails leaves the file as it was", async () => {
  const mem = new MemFilesApi();
  const { files } = lent(mem);
  for (const size of [10, 2 * BLOCK]) {
    await files.write("/a", [bytes(5)]);
    const failing = (async function* () {
      yield bytes(size);
      throw new Error("cut");
    })();
    await expect(files.write("/a", failing)).rejects.toThrow("cut");
    expect((await read(mem, "/a")).length).toBe(5);
  }
});

test("the windows of a pack come from few blocks, and a file written again is read again", async () => {
  const mem = new MemFilesApi();
  const { files, calls } = lent(mem);
  const pack = "/.git/objects/pack/pack-1.pack";
  const content = bytes(2 * BLOCK + 100);
  await mem.write(pack, [content]);
  const window = 65_536;
  for (let at = 0; at < content.length; at += window)
    expect(same(await read(files, pack, at, window), content.subarray(at, at + window))).toBe(true);
  expect(calls).toEqual(["read", "read", "read"]);
  // over the edge of two blocks, past the end, and whole
  expect(same(await read(files, pack, BLOCK - 5, 10), content.subarray(BLOCK - 5, BLOCK + 5))).toBe(
    true,
  );
  expect((await read(files, pack, content.length, 10)).length).toBe(0);
  expect(same(await read(files, pack), content)).toBe(true);
  expect(calls.length).toBe(3);

  const next = bytes(100, 7);
  await files.write("/.git/objects/new", [next]);
  await files.move("/.git/objects/new", pack);
  expect(same(await read(files, pack), next)).toBe(true);
  await files.remove("/.git/objects/pack");
  expect((await read(files, pack)).length).toBe(0);
});

test("a folder met is not asked for again, until it is removed", async () => {
  const mem = new MemFilesApi();
  const { files: asked, calls } = lent(mem);
  const files = listedOnce(asked);
  await files.write("/docs/deep/a.md", [bytes(1)]);
  calls.length = 0;
  for (const name of ["b", "c", "d"]) {
    for (const folder of ["/docs", "/docs/deep"])
      expect((await files.stats(folder))?.kind).toBe("directory");
    await files.mkdir("/docs/deep");
    expect(await files.stats(`/docs/deep/${name}.md`)).toBeUndefined();
    await files.write(`/docs/deep/${name}.md`, [bytes(1)]);
  }
  expect(calls.filter((c) => c === "files.stats").length).toBe(2 + 3);
  expect(calls).not.toContain("files.mkdir");
  // a file someone else put there meanwhile is seen
  await mem.write("/docs/deep/theirs.md", [bytes(1)]);
  expect((await files.stats("/docs/deep/theirs.md"))?.kind).toBe("file");
  expect(await Array.fromAsync(files.list("/docs/deep/theirs.md"))).toEqual([]);

  await files.remove("/docs");
  expect(await files.stats("/docs/deep")).toBeUndefined();
  expect(await files.exists("/docs")).toBe(false);
  await files.write("/docs", [bytes(1)]);
  expect((await files.stats("/docs"))?.kind).toBe("file");
  await files.remove("/docs");
  await files.mkdir("/docs");
  expect((await mem.stats("/docs"))?.kind).toBe("directory");
});

test("on a storage that ignores case, a folder removed by one name is gone by the other", async () => {
  const mem = new MemFilesApi();
  const ignoring = new Proxy(mem, {
    get(target, name) {
      const its = Reflect.get(target, name);
      if (typeof its !== "function") return its;
      return (path: string, ...args: unknown[]) => its.apply(target, [path.toLowerCase(), ...args]);
    },
  });
  const files = listedOnce(ignoring);
  await files.write("/docs/a.md", [bytes(1)]);
  for (const name of ["/docs", "/Docs"]) expect((await files.stats(name))?.kind).toBe("directory");
  await files.remove("/Docs");
  expect(await files.stats("/docs")).toBeUndefined();
  expect(await files.exists("/docs")).toBe(false);
});

test("a checkout of many files does not ask for their folders again for each", async () => {
  const mem = new MemFilesApi();
  let calls = 0;
  const { project } = projectOn(
    new Proxy(mem, {
      get(target, name) {
        const its = Reflect.get(target, name);
        if (typeof its !== "function") return its;
        return (...args: unknown[]) => {
          if (!String(args[0]).startsWith("/.git")) calls++;
          return its.apply(target, args);
        };
      },
    }),
  );
  await perform(project, "init", {});
  const N = 60;
  const me = { paths: [], name: "a", email: "a@x" };
  await mem.write("/keep.md", [bytes(1)]);
  await perform(project, "commit", { ...me, message: "one" });
  await perform(project, "createBranch", { name: "few" });
  for (let i = 0; i < N; i++) await mem.write(`/docs/deep/${i}.md`, [bytes(i + 1)]);
  await perform(project, "commit", { ...me, message: "many" });
  await perform(project, "switch", { name: "few", create: false });
  expect(await mem.exists("/docs/deep/1.md")).toBe(false);
  calls = 0;
  await perform(project, "switch", { name: "main", create: false });
  expect((await read(mem, "/docs/deep/7.md")).length).toBe(8);
  expect(calls).toBeLessThan(8 * N);
});
