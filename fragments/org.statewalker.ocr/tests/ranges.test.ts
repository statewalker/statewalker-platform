// A file read by ranges by a loaded Worker (ranges.ts, ranges-worker.ts): what each side does when
// the other, or the file's storage, fails; and how a large file is told from another.

import type { FileContent } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import {
  answerRange,
  converse,
  type LentFile,
  lending,
  readRange,
  StorageFailed,
} from "../src/ranges.js";
import { type RangeFile, type Send, working } from "../src/ranges-worker.js";
import { identify } from "../src/recognition.js";

const MB = 1024 * 1024;

/** A loaded Worker that does `its` with the file it is given. */
const worker = (its: (file: RangeFile, send: Send) => Promise<void>) => ({
  work: (_: unknown, size: number, ...host: [never, never]) => working(size, ...host, its),
});
const wait = (ms: number) => new Promise((next) => setTimeout(next, ms));

/** A stored file whose bytes are `byte(at)`, and how many of them were read. */
function stored(size: number, byte = (at: number) => at % 251, lastModified = 1) {
  const its = { read: 0, longest: 0 };
  const files = {
    stats: async () => ({ kind: "file", size, lastModified }),
    async *read(_: string, { start = 0, length = size }: { start?: number; length?: number } = {}) {
      its.read += length;
      its.longest = Math.max(its.longest, length);
      // in parts, as storages give them
      for (let at = start; at < start + length; at += 60_000) {
        const part = Math.min(60_000, start + length - at);
        yield Uint8Array.from({ length: part }, (_, i) => byte(at + i));
      }
    },
  };
  const bytes = () => readRange({ files, path: "/a" } as never, 0, size);
  return { content: { files, path: "/a", bytes } as unknown as FileContent, its };
}

/** Lends `content` to a Worker that does `its`; what it found. */
async function lent(
  content: FileContent,
  size: number,
  its: Parameters<typeof worker>[0],
  { time = 1000, most = 100 } = {},
) {
  const found: unknown[] = [];
  const how = await lending(content, size, (file) =>
    converse(
      { ask: answerRange as never },
      worker(its),
      {},
      file,
      time,
      async (head, body) => found.push(body.length ? [head, ...body] : head) < most,
    ),
  );
  return { how, found };
}

test("a Worker gets the ranges it asks for, large ones in parts, and is heard in order", async () => {
  const size = 20 * MB;
  const { content, its } = stored(size);
  const { how, found } = await lent(content, size, async (file, send) => {
    const [end, large, none] = await Promise.all([
      file.get(size - 2, size),
      file.get(1, 1 + 17 * MB),
      file.get(5, 5),
    ]);
    await send({ large: large.length, none: none.length }, end);
    await send({ right: large.every((value, i) => value === (i + 1) % 251) });
  });
  expect(how).toBe("done");
  expect(found).toEqual([
    [{ large: 17 * MB, none: 0 }, (size - 2) % 251, (size - 1) % 251],
    { right: true },
  ]);
  expect(its.longest).toBe(8 * MB);
}, 20_000);

test("a Worker whose finds are not wanted any more stops", async () => {
  const { content } = stored(10);
  let made = 0;
  const { how, found } = await lent(
    content,
    10,
    async (_, send) => {
      for (;;) await send({ n: ++made });
    },
    { most: 3 },
  );
  expect(how).toBe("done");
  expect(found).toHaveLength(3);
  expect(made).toBeLessThanOrEqual(4);
});

test("the storage's failure is told from the Worker's, whatever the Worker makes of it", async () => {
  const { content } = stored(10);
  const broken = {
    ...content,
    files: {
      // biome-ignore lint/correctness/useYield: it fails before
      async *read() {
        throw new Error("away");
      },
    },
  } as unknown as FileContent;
  const reads = async (file: RangeFile, send: Send) => {
    await file.get(0, 5).catch(() => send({ failed: "damaged" }));
  };
  await expect(lent(broken, 10, reads)).rejects.toThrow(StorageFailed);
  // one that hears of it and goes on for ever
  const hangs = async (file: RangeFile) => {
    await file.get(0, 5).catch(() => new Promise(() => {}));
  };
  await expect(lent(broken, 10, hangs, { time: 100 })).rejects.toThrow(StorageFailed);
  // a file that got shorter
  const cut = {
    ...content,
    files: {
      async *read() {
        yield new Uint8Array(4);
      },
    },
  } as unknown as FileContent;
  await expect(lent(cut, 10, async (file) => void (await file.get(0, 5)))).rejects.toThrow(
    "changed while it was read",
  );
  const ends = async () => {
    throw new Error("out of memory");
  };
  await expect(lent(content, 10, ends)).rejects.toThrow("out of memory");
});

test("a Worker is late when it does nothing, not when the storage is slow", async () => {
  const { content } = stored(10);
  const { how } = await lent(content, 10, () => new Promise(() => {}), { time: 50 });
  expect(how).toBe("late");
  const slow = {
    ...content,
    files: {
      async *read() {
        await wait(300);
        yield new Uint8Array(5);
      },
    },
  } as unknown as FileContent;
  const reads = async (file: RangeFile, send: Send) => {
    await send({ size: (await file.get(0, 5)).length });
  };
  expect(await lent(slow, 10, reads, { time: 100 })).toEqual({ how: "done", found: [{ size: 5 }] });
});

test("a file is read only while it is lent", async () => {
  const { content } = stored(10);
  let file: LentFile | undefined;
  await lending(content, 10, async (its) => {
    file = its;
    expect(await answerRange("range", [its.token, 2, 3])).toEqual(Uint8Array.of(2, 3, 4));
  });
  await expect(answerRange("range", [file?.token, 2, 3])).rejects.toThrow("No such file");
});

test("a large file is known by its size, its date and samples of it, not read whole", async () => {
  const size = 60 * MB;
  const { content, its } = stored(size);
  const known = await identify(content);
  expect(known?.size).toBe(size);
  expect(its.read).toBeLessThan(2 * MB);
  const other = async (...args: Parameters<typeof stored>) =>
    (await identify(stored(...args).content))?.hash;
  expect(await other(size)).toBe(known?.hash);
  expect(await other(size, undefined, 2)).not.toBe(known?.hash);
  expect(await other(size + 1)).not.toBe(known?.hash);
  // its end: where a PDF says what changed
  const end = (at: number) => (at === size - 1 ? 255 : at % 251);
  expect(await other(size, end)).not.toBe(known?.hash);
});
