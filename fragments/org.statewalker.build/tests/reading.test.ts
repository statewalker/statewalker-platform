// How files are read apart from the batches (src/reading.ts): a storage that goes away and comes
// back, one that may end the host read alone and last, and work that lasts longer than a step.

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { Reads, type ReadsOptions, sleep, Tries, upTo, type Wanted } from "../src/reading.js";

const limits = {
  parallel: 3,
  waiting: 100,
  size: 1000,
  busyMs: 5,
  busyFor: 50,
  fileMs: 1000,
  awayMs: 20,
  tries: 3,
};
const wanted = (names: string, tries: Record<string, number> = {}): Wanted[] =>
  [...names].map((path) => ({ path, of: "1", first: false, tries: tries[path] ?? 0 }));
const made = (o: Partial<ReadsOptions<string>>, l: Partial<typeof limits> = {}) =>
  new Reads<string>({
    read: async (path) => ({ read: path, size: 1 }),
    away: async () => false,
    starting: async () => {},
    limits: () => ({ ...limits, ...l }),
    ...o,
  });
const until = async (check: () => boolean) => {
  for (let n = 0; !check(); n++) {
    if (n > 400) throw new Error("timed out");
    await sleep(5);
  }
};

test("while the storage does not answer no file fails; they are read when it is back", async () => {
  let away = true;
  let asked = 0;
  const reads = made({
    read: async (path) => {
      asked++;
      if (away) throw new Error("no page");
      return { read: path, size: 1 };
    },
    away: async () => away,
  });
  reads.want(wanted("abcde"));
  await until(() => reads.awaySince !== undefined && !reads.asking);
  const before = asked;
  await sleep(100);
  // nobody asks any more (the host was closed, say): nor does it
  expect(asked).toBe(before);
  for (let n = 0; n < 50; n++) {
    reads.want(wanted("abcde"));
    await sleep(2);
  }
  expect([..."abcde"].some(reads.ended)).toBe(false);
  // asked now and then, by one file
  expect(asked).toBeGreaterThan(before);
  expect(asked).toBeLessThan(12);
  away = false;
  await sleep(limits.awayMs);
  reads.want(wanted("abcde"));
  await until(() => [..."abcde"].every(reads.ended));
  expect(reads.awaySince).toBeUndefined();
  expect(reads.take("a", "1")).toEqual({ read: "a", size: 1 });
  reads.stop();
});

test("those that ended the host are read last, one at a time; too often, not at all", async () => {
  const read: string[] = [];
  let now = 0;
  const beside: number[] = [];
  const announced: string[][] = [];
  const reads = made({
    read: async (path) => {
      read.push(path);
      now++;
      if ("ab".includes(path)) beside.push(now);
      await sleep(10);
      now--;
      return { read: path, size: 1 };
    },
    starting: async (paths) => void announced.push(paths),
  });
  reads.want(wanted("abcdef", { a: 1, b: 2, c: 3 }));
  await until(() => [..."def"].every(reads.ended));
  await sleep(30);
  // not before what was read is taken, to be written
  expect(read).toEqual(["d", "e", "f"]);
  expect(reads.left).toBe(false);
  for (const path of "def") reads.take(path, "1");
  reads.want(wanted("abc", { a: 1, b: 2, c: 3 }));
  for (const path of "ab") {
    await until(() => reads.ended(path));
    reads.take(path, "1");
    reads.want(wanted("bc", { b: 2, c: 3 }).slice(path === "b" ? 1 : 0));
  }
  await until(() => reads.ended("c"));
  expect(read.slice(-2)).toEqual(["a", "b"]);
  expect(beside).toEqual([1, 1]);
  expect(announced).toEqual([["d", "e", "f"], ["a"], ["b"]]);
  expect(reads.take("c", "1")).toMatchObject({ error: expect.any(Error) });
  reads.stop();
});

test("a file deleted while it is read, or before it is written, holds up no other", async () => {
  const sizes: Record<string, number> = { a: 5000 };
  const reads = made({
    read: async (path) => {
      await sleep(path === "b" ? 60 : 5);
      return { read: path, size: sizes[path] ?? 1 };
    },
  });
  reads.want(wanted("abcd", { c: 1, d: 1 }));
  await until(() => reads.ended("a"));
  expect(reads.full).toBe(true);
  // "a" and "b" are gone: one was read, the other is being read
  reads.want(wanted("cd", { c: 1, d: 1 }));
  expect(reads.full).toBe(false);
  await until(() => reads.ended("c"));
  reads.take("c", "1");
  reads.want(wanted("d", { d: 1 }));
  await until(() => reads.ended("d"));
  expect(reads.ended("b")).toBe(false);
  reads.stop();
});

test("files refused as busy are asked for now and then, each in its turn", async () => {
  let reading = 0;
  let refused = 0;
  let written = 0;
  const reads = made(
    {
      read: async (path) => {
        if (path === "z") return { read: path, size: 1 };
        if (reading) {
          refused++;
          return "busy";
        }
        reading++;
        await sleep(100);
        reading--;
        return { read: path, size: 1 };
      },
      starting: async () => void written++,
    },
    { busyMs: 20, busyFor: 5000 },
  );
  const files = Array.from({ length: 300 }, (_, i) => `f${i}`);
  reads.want([...files, "z"].map((path) => ({ path, of: "1", first: false, tries: 0 })));
  await sleep(600);
  // two places ask every 20 ms; some files are read meanwhile
  expect(refused).toBeGreaterThan(5);
  expect(refused).toBeLessThan(65);
  expect(written).toBeLessThan(10);
  expect(files.filter(reads.ended).length).toBeGreaterThan(2);
  reads.stop();
});

test("no more is read than is soon written, and nothing twice", async () => {
  const read: string[] = [];
  const reads = made({
    read: async (path) => {
      read.push(path);
      return { read: path, size: 600 };
    },
  });
  reads.want(wanted("abcdefgh"));
  await sleep(100);
  expect(read.length).toBeLessThan(8);
  for (const path of read.slice()) reads.take(path, "1");
  reads.wake();
  reads.want(wanted("abcdefgh").filter(({ path }) => !read.includes(path)));
  await sleep(100);
  expect(new Set(read).size).toBe(read.length);
  reads.stop();
});

test("what was running when the host ended is counted, as long as it is the same file", async () => {
  const files = new MemFilesApi();
  const of = async (task: string) => (task === "gone" ? undefined : "1");
  const first = await Tries.open(files, true, of);
  await first.run("reads", ["a", "gone"]);
  await first.run("batch", ["b"]);
  // another workspace took over: the host did not end
  expect((await Tries.open(files, false, of)).of("a", "1")).toBe(0);
  const second = await Tries.open(files, true, of);
  expect(["a", "b", "gone"].map((t) => second.of(t, "1"))).toEqual([1, 1, 0]);
  expect(second.of("a", "2")).toBe(0);
  await second.done(["b"]);
  // nothing ran
  const third = await Tries.open(files, true, of);
  expect(["a", "b"].map((t) => third.of(t, "1"))).toEqual([1, 0]);
});

test("work longer than a step goes on, and the next step has its result", async () => {
  const held: { work?: Promise<{ n: number }> } = {};
  let started = 0;
  const start = async () => {
    started++;
    await sleep(60);
    return { n: started };
  };
  expect(await upTo(held, start, 10)).toBeUndefined();
  expect(await upTo(held, start, 10)).toBeUndefined();
  expect(await upTo(held, start, 1000)).toEqual({ n: 1 });
  expect(await upTo(held, start, 1000)).toEqual({ n: 2 });
});
