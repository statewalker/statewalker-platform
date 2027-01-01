// A file read by ranges, however large, by a Worker that is given nothing: no binding, no network.
// Only the runtime half reads files, so what the Worker asks for goes through three hands:
//
//   Worker --`get(10, 20)`--> server part --`ctx.ask`--> runtime half --> the file's storage
//
// The runtime half lends the file for the time of one call (`lending`, `answerRange`); the server
// part passes ranges on, and what the Worker finds back (`converse`). The Worker's side is
// ranges-worker.ts. org.statewalker.pdf reads the text of its PDFs so too.

import type { ServerContext } from "@statewalker/core.sdk";
import type { FileContent } from "@statewalker/system.files/api";
import type { FileWorker } from "./ranges-worker.js";

export { turns } from "./turns.js";

/** A file the runtime half lends to the server part of its fragment. */
export interface LentFile {
  /** Names it while it is lent. */
  token: string;
  size: number;
}

/** The most bytes of one call between a host's parts, which carry 32 MB at most. */
const PART = 8 * 1024 * 1024;
/** How many ranges are read at once: a storage has so many streams for all who read it. */
const READS = 8;

// ---- the runtime half ----

const lent = new Map<string, FileContent>();

/** Bytes `start` to `start + length` of a file. */
export async function readRange(
  { files, path }: Pick<FileContent, "files" | "path">,
  start: number,
  length: number,
): Promise<Uint8Array> {
  const bytes = new Uint8Array(length);
  let at = 0;
  for await (const part of files.read(path, { start, length })) {
    if (at + part.length > length) break;
    bytes.set(part, at);
    at += part.length;
  }
  if (at !== length) throw new Error(`${path} changed while it was read`);
  return bytes;
}

/** Runs `work`, during which the server part may ask for ranges of the file. */
export async function lending<T>(
  content: FileContent,
  size: number,
  work: (file: LentFile) => Promise<T>,
): Promise<T> {
  const token = crypto.randomUUID();
  lent.set(token, content);
  try {
    return await work({ token, size });
  } finally {
    lent.delete(token);
  }
}

/** A file so large is known by samples of it, its size and its date: reading it all takes long. */
const LARGE = 30 * 1024 * 1024;
const SAMPLES = 16;
const SAMPLE = 64 * 1024;

async function hashOf(...parts: BlobPart[]): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await new Blob(parts).arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What tells a file's content from another's, and its size; undefined when it is not there.
 * `dated`: false where a copy of a large file, with a date of its own, is to be known as the same. */
export async function identify(
  content: FileContent,
  dated = true,
): Promise<{ size: number; hash: string } | undefined> {
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") return undefined;
  const { size, lastModified } = stats;
  if (size <= LARGE) {
    const bytes = await content.bytes();
    return bytes && { size: bytes.length, hash: await hashOf(bytes as BlobPart) };
  }
  const parts: Uint8Array[] = [
    new TextEncoder().encode(dated ? `${size} ${lastModified}` : `${size}`),
  ];
  for (let i = 0; i < SAMPLES; i++)
    parts.push(await readRange(content, Math.floor(((size - SAMPLE) * i) / (SAMPLES - 1)), SAMPLE));
  return { size, hash: await hashOf(...(parts as BlobPart[])) };
}

const RANGE = "range";
/** The runtime half's answer (`answer` of `defineFragment`) to what the server part asks. */
export async function answerRange(op: string, args: unknown[]): Promise<Uint8Array> {
  const [token, start, length] = args as [string, number, number];
  const content = lent.get(token);
  if (op !== RANGE || !content) throw new Error("No such file is lent");
  return readRange(content, start, length);
}

// ---- the server part ----

/** The storage of the file failed, not the Worker. */
export class StorageFailed extends Error {}

/** What `its` gives, or `late` after `time` ms. It may fail later, unheard. */
export async function within<T, L>(its: Promise<T>, time: number, late: L): Promise<T | L> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  its.catch(() => undefined);
  try {
    return await Promise.race([
      its,
      new Promise<L>((resolve) => {
        timer = setTimeout(() => resolve(late), time);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Has a loaded Worker work on a file (`working` in ranges-worker.ts), as `ask` says: gives it the
 * ranges it asks for, and `take` what it finds, until `take` answers false or the Worker is done.
 * "late": nothing was heard of it for `time` ms, the time its ranges and `take` need left out.
 * Throws `StorageFailed`, what `take` throws, or another error when the Worker ended. */
export async function converse<H extends object>(
  { ask }: Pick<ServerContext, "ask">,
  worker: unknown,
  asked: unknown,
  { token, size }: LentFile,
  time: number,
  take: (head: H, body: Uint8Array) => Promise<boolean>,
): Promise<"done" | "late"> {
  /** What failed here, not in the Worker: whatever it says then, this is why. */
  let failed: { error: unknown } | undefined;
  let more = true;
  let heard = Date.now();
  /** What is done here for the Worker. */
  let busy = 0;
  const here = async <T>(work: () => Promise<T>): Promise<T> => {
    busy++;
    try {
      return await work();
    } catch (error) {
      failed ??= { error };
      throw error;
    } finally {
      busy--;
      heard = Date.now();
    }
  };
  let reads = 0;
  const waiting: (() => void)[] = [];
  const read = async (from: number, to: number) => {
    if (reads >= READS) await new Promise<void>((next) => waiting.push(next));
    else reads++;
    try {
      if (failed) throw failed.error;
      return (await ask(RANGE, [token, from, to - from])) as Uint8Array;
    } catch (e) {
      throw e instanceof StorageFailed ? e : new StorageFailed(String(e));
    } finally {
      // its place goes to the next
      const next = waiting.shift();
      if (next) next();
      else reads--;
    }
  };
  const get = (start: number, end: number) =>
    here(async () => {
      if (end - start <= PART) return read(start, end);
      const bytes = new Uint8Array(end - start);
      for (let at = start; at < end; at += PART)
        bytes.set(await read(at, Math.min(at + PART, end)), at - start);
      return bytes;
    });
  const send = (head: object, body: Uint8Array) =>
    here(async () => {
      more = more && (await take(head as H, body));
      return more;
    });
  const work = (worker as FileWorker).work(asked, size, get, send).then(() => "done" as const);
  try {
    for (;;) {
      const left = busy ? time : heard + time - Date.now();
      if (failed && left <= 0) break;
      if (left <= 0) return more ? "late" : "done";
      const done = await within(work, left, undefined);
      if (done && failed) break;
      if (done) return done;
    }
  } catch (e) {
    if (!failed) {
      // it was told to stop, and its host ended it
      if (!more) return "done";
      throw e;
    }
  }
  throw failed?.error;
}
