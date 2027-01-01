// Reads over webrun-files-rpc: a small file in one call, a long one whole and in order; the same
// question on its way asked once, and never answered by what was asked before a change.

import { quickReads, readsAhead } from "@statewalker/core.sdk/files";
import { type FilesApi, readFile } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { type FilesRpc, newFilesRpcClient, newFilesRpcServer } from "@statewalker/webrun-files-rpc";
import { expect, test } from "vitest";

function setup(wrap: (rpc: FilesRpc) => FilesRpc = readsAhead) {
  const fs: FilesApi = new MemFilesApi();
  const server = wrap(newFilesRpcServer({ fs, chunkSize: 1000 }));
  const calls: string[] = [];
  const rpc = new Proxy(server, {
    get: (target, key) => {
      const call = Reflect.get(target, key) as (...args: unknown[]) => unknown;
      return (...args: unknown[]) => {
        calls.push(String(key));
        return call(...args);
      };
    },
  });
  return { fs, calls, quick: quickReads(rpc) };
}
const bytes = (length: number) => Uint8Array.from({ length }, (_, i) => i % 251);

test("a small file, an empty one and a missing one take one call", async () => {
  const { fs, calls, quick } = setup();
  const files = newFilesRpcClient({ rpc: quick });
  await fs.write("/small", [bytes(40)]);
  await fs.write("/empty", []);
  for (const [path, length] of [
    ["/small", 40],
    ["/empty", 0],
    ["/none", 0],
  ] as const) {
    expect(await readFile(files, path)).toEqual(bytes(length));
    expect(calls.splice(0), path).toEqual(["openRead"]);
  }
});

test("files are read whole, in order, with either end as it was", async () => {
  const long = bytes(100_000);
  // (comparing so many bytes one by one is slow)
  const same = (got: Uint8Array) => Buffer.compare(got, long) === 0;
  for (const wrap of [readsAhead, (rpc: FilesRpc) => rpc]) {
    const { fs, quick } = setup(wrap);
    await fs.write("/long", [long]);
    expect(same(await readFile(newFilesRpcClient({ rpc: quick }), "/long"))).toBe(true);
  }
  const { fs } = setup();
  await fs.write("/long", [long]);
  await fs.write("/small", [bytes(40)]);
  const old = newFilesRpcClient({ rpc: readsAhead(newFilesRpcServer({ fs, chunkSize: 1000 })) });
  expect(same(await readFile(old, "/long"))).toBe(true);
  expect(await readFile(old, "/small")).toEqual(bytes(40));
});

test("a reader that stops early closes its stream", async () => {
  const { fs, calls, quick } = setup();
  await fs.write("/long", [bytes(500_000)]);
  for await (const _ of newFilesRpcClient({ rpc: quick }).read("/long")) break;
  expect(calls).toContain("closeRead");
});

test("the same question on its way is asked once, a change in between asks again", async () => {
  const { calls, quick } = setup();
  await Promise.all([quick.exists("/a"), quick.exists("/a"), quick.stats("/a")]);
  expect(calls.splice(0)).toEqual(["exists", "stats"]);
  const before = quick.exists("/a");
  const made = quick.mkdir("/a");
  const after = quick.exists("/a");
  await Promise.all([before, made, after]);
  expect(calls).toEqual(["exists", "mkdir", "exists"]);
  expect(await quick.exists("/a")).toBe(true);
});
