// A folder listed page by page is read once, whatever its length, and its pages are those of a
// listing that starts again each time.

import type { FileInfo, FilesApi, ListOptions } from "@statewalker/webrun-files";
import { expect, test, vi } from "vitest";
import { LIST_PAGE, pagedList } from "../src/files/index.js";

function folder(length: number, honoursAfter = true) {
  const entries: FileInfo[] = Array.from({ length }, (_, i) => {
    const name = `f${String(i).padStart(5, "0")}`;
    return { kind: "file", name, path: `/${name}`, size: i, lastModified: 1 };
  });
  const counts = { lists: 0, closed: 0 };
  const files = {
    async *list(_path: string, { after }: ListOptions = {}) {
      counts.lists++;
      try {
        for (const e of entries)
          if (!honoursAfter || after === undefined || e.path > after) yield { ...e };
      } finally {
        counts.closed++;
      }
    },
  } as unknown as FilesApi;
  return { files, counts, names: entries.map((e) => e.name) };
}

async function all(list: ReturnType<typeof pagedList>, limit: number) {
  const out: string[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await list("/", { limit, ...(after ? { after } : {}) });
    out.push(...page.entries.map((e) => e.name));
    if (!page.more) return out;
    after = page.entries.at(-1)?.path;
  }
}

test("a folder in pages is listed once", async () => {
  const { files, counts, names } = folder(1000);
  expect(await all(pagedList(files), 100)).toEqual(names);
  expect(counts).toEqual({ lists: 1, closed: 1 });
});

test("two listings at once give each their whole folder", async () => {
  for (const honours of [true, false]) {
    const { files, names } = folder(500, honours);
    const list = pagedList(files);
    const both = await Promise.all([all(list, 70), all(list, 70)]);
    expect(both).toEqual([names, names]);
  }
});

test("a page asked again, or too late, is listed anew; what waited is closed", async () => {
  const { files, counts, names } = folder(30);
  let now = 0;
  const list = pagedList(files, () => now);
  const first = await list("/", { limit: 10 });
  const after = first.entries.at(-1)?.path as string;
  const second = async () => (await list("/", { limit: 10, after })).entries.map((e) => e.name);
  expect(await second()).toEqual(names.slice(10, 20));
  expect(counts.lists).toBe(1);
  expect(await second()).toEqual(names.slice(10, 20));
  expect(counts.lists).toBe(2);
  now = 60_000;
  await list("/", { limit: 100 });
  expect(counts).toEqual({ lists: 3, closed: 3 });
});

test("a page holds no more than LIST_PAGE", async () => {
  const { files } = folder(LIST_PAGE + 1);
  const { entries, more } = await pagedList(files)("/", { limit: 1_000_000 });
  expect([entries.length, more]).toEqual([LIST_PAGE, true]);
});

test("a storage that takes long fills shorter pages, none lost, read once", async () => {
  vi.useFakeTimers();
  try {
    let lists = 0;
    const files = {
      async *list() {
        lists++;
        for (let i = 0; i < 10; i++) {
          await new Promise((done) => setTimeout(done, 2000));
          yield { kind: "file", name: `f${i}`, path: `/f${i}`, size: i, lastModified: 1 };
        }
      },
    } as unknown as FilesApi;
    const list = pagedList(files);
    const names: string[] = [];
    let after: string | undefined;
    for (let more = true; more; ) {
      const asked = list("/", { ...(after ? { after } : {}) });
      await vi.advanceTimersByTimeAsync(6000);
      const page = await Promise.race([asked, Promise.reject(new Error("not answered in 6 s"))]);
      names.push(...page.entries.map((e) => e.name));
      after = page.entries.at(-1)?.path;
      more = page.more;
    }
    expect(names).toEqual(Array.from({ length: 10 }, (_, i) => `f${i}`));
    expect(lists).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});
