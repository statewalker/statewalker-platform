// The project's files as the server part reaches them: every call goes to the runtime half and back,
// some milliseconds each. So a small file is read or written in one call, not in the five or six of
// a stream, and git's object files, which it reads in short windows, come in blocks that are kept
// for the next window. Larger files stream (@statewalker/webrun-files-rpc).

import type { FilesApi, ReadOptions } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import type { Ask } from "./halves.js";

/** The bytes of a file one call carries, and a block of an object file: what the `sqlite` storage
 * keeps as one compressed block, so that none is decompressed twice for two windows. */
export const BLOCK = 1024 * 1024;
/** The blocks kept at most. */
const KEPT = 8;

/** Git's object files: a pack is never written again, and only this operation writes the others. */
const isObject = (path: string) => /^\/?\.git\/objects\//.test(path);
const clean = (path: string) => `/${path.replace(/^\/+|\/+$/g, "")}`;

/** `files`' answer to one call of `lentFiles`: at most `length` bytes of a file, from `start`. */
export async function bytesOf(files: FilesApi, path: string, start: number, length: number) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of files.read(path, { start, length })) {
    parts.push(part);
    size += part.length;
  }
  if (parts.length === 1) return (parts[0] as Uint8Array).slice();
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export function lentFiles(ask: Ask): FilesApi {
  const files = newFilesRpcClient({
    rpc: new Proxy({} as FilesRpc, {
      get:
        (_, method) =>
        (...args: unknown[]) =>
          ask("files", method, args),
    }),
    chunkSize: BLOCK,
  });
  const read = (path: string, start: number, length: number) =>
    ask("read", path, start, length) as Promise<Uint8Array>;

  /** The blocks of object files read last, the oldest first. */
  const blocks = new Map<string, Promise<Uint8Array>>();
  const block = (path: string, start: number) => {
    const key = `${start} ${path}`;
    const its = blocks.get(key) ?? read(path, start, BLOCK);
    blocks.delete(key);
    blocks.set(key, its);
    its.catch(() => blocks.delete(key));
    for (const oldest of blocks.keys()) {
      if (blocks.size <= KEPT) break;
      blocks.delete(oldest);
    }
    return its;
  };
  const forget = (path: string) => {
    const at = clean(path);
    for (const key of blocks.keys()) {
      const its = key.slice(key.indexOf(" ") + 1);
      if (its === at || its.startsWith(`${at}/`)) blocks.delete(key);
    }
  };
  const changing = async <T>(paths: string[], change: () => Promise<T>) => {
    paths.forEach(forget);
    try {
      return await change();
    } finally {
      paths.forEach(forget);
    }
  };

  return {
    async *read(path: string, options: ReadOptions = {}) {
      const { start = 0, length = Number.POSITIVE_INFINITY, signal } = options;
      signal?.throwIfAborted();
      if (length <= 0) return;
      if (isObject(path)) {
        const end = start + length;
        for (let at = start; at < end; ) {
          const from = at - (at % BLOCK);
          const bytes = await block(clean(path), from);
          signal?.throwIfAborted();
          const part = bytes.slice(at - from, Math.min(end - from, bytes.length));
          if (part.length) yield part;
          if (bytes.length < BLOCK) return;
          at = from + BLOCK;
        }
        return;
      }
      if (length > BLOCK) {
        const first = await read(path, start, BLOCK);
        // (a larger one is read as one stream, so that it is one state of the file)
        if (first.length === BLOCK) yield* files.read(path, options);
        else if (first.length) yield first;
        return;
      }
      const bytes = await read(path, start, length);
      signal?.throwIfAborted();
      if (bytes.length) yield bytes;
    },
    write: (path, content) =>
      changing([path], async () => {
        const first: Uint8Array[] = [];
        let size = 0;
        const rest = (
          Symbol.asyncIterator in content
            ? content[Symbol.asyncIterator]()
            : (content as Iterable<Uint8Array>)[Symbol.iterator]()
        ) as AsyncIterator<Uint8Array>;
        while (size <= BLOCK) {
          const { done, value } = await rest.next();
          if (done) {
            await ask("write", path, first);
            return;
          }
          first.push(value.slice());
          size += value.length;
        }
        await files.write(
          path,
          (async function* () {
            try {
              yield* first.splice(0);
              for (let next = await rest.next(); !next.done; next = await rest.next())
                yield next.value;
            } finally {
              await rest.return?.();
            }
          })(),
        );
      }),
    append: (path: string, content: Parameters<FilesApi["write"]>[1]) =>
      changing([path], () => files.append(path, content)),
    list: (path, options) => files.list(path, options),
    stats: (path) => files.stats(path),
    exists: (path) => files.exists(path),
    mkdir: (path) => files.mkdir(path),
    remove: (path) => changing([path], () => files.remove(path)),
    move: (from, to) => changing([from, to], () => files.move(from, to)),
    copy: (from, to) => changing([from, to], () => files.copy(from, to)),
  } as FilesApi;
}
