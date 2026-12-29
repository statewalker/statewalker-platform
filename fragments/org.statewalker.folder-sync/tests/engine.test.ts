// The synchronization itself, on three FilesApis in memory: no platform.

import type { FilesApi } from "@statewalker/webrun-files";
import { tryReadText, writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { type FolderSync, openSync, type SyncOptions } from "../src/engine.js";

async function pair(
  a: Record<string, string> = {},
  b: Record<string, string> = {},
  more: Partial<SyncOptions> = {},
) {
  const files = (of: Record<string, string>) =>
    new MemFilesApi({
      initialFiles: Object.fromEntries(Object.entries(of).map(([k, v]) => [`/${k}`, v])),
    });
  const [A, B, state] = [files(a), files(b), new MemFilesApi()];
  const wrote: string[] = [];
  const options: SyncOptions = {
    a: A,
    b: B,
    state,
    onWrite: (side, path) => wrote.push(`${side}:${path}`),
    ...more,
  };
  let sync = await openSync(options);
  return {
    A,
    B,
    wrote,
    get sync() {
      return sync;
    },
    /** The host stopped and started again. */
    reopen: async (changes: Partial<SyncOptions> = {}) => {
      sync = await openSync({ ...options, ...changes });
      return sync;
    },
    all: async () => {
      wrote.length = 0;
      await sync.look();
      await drain(sync);
      return [...wrote].sort();
    },
  };
}
async function drain(sync: FolderSync) {
  while ((await sync.step()).left);
}
async function tree(files: FilesApi) {
  const out: Record<string, string> = {};
  for await (const e of files.list("/", { recursive: true }))
    if (e.kind === "file") out[e.path.slice(1)] = (await tryReadText(files, e.path)) ?? "";
  return out;
}
const later = () => new Promise((r) => setTimeout(r, 5));
const write = async (files: FilesApi, path: string, text: string) => {
  await later(); // another time than the version before
  await writeText(files, `/${path}`, text);
};

test("the first run copies what each side has alone; the next one does nothing", async () => {
  const p = await pair({ "x.md": "x", "d/y.md": "y", same: "s" }, { "z.md": "z", same: "s" });
  expect(await p.all()).toEqual(["a:z.md", "b:d/y.md", "b:x.md"]);
  expect(await tree(p.A)).toEqual({ "x.md": "x", "d/y.md": "y", "z.md": "z", same: "s" });
  expect(await tree(p.B)).toEqual(await tree(p.A));
  expect(await p.sync.count()).toBe(4);
  expect(await p.all()).toEqual([]);
  await p.reopen();
  expect(await p.all()).toEqual([]);
});

test("a change goes to the other side, whichever it is made on", async () => {
  const p = await pair({ one: "1", two: "2" });
  await p.all();
  await write(p.A, "one", "one, longer");
  await write(p.B, "two", "9"); // the same size
  await write(p.B, "three", "3");
  expect(await p.all()).toEqual(["a:three", "a:two", "b:one"]);
  expect(await tree(p.A)).toEqual({ one: "one, longer", two: "9", three: "3" });
  expect(await tree(p.B)).toEqual(await tree(p.A));
});

test("a deletion goes to the other side, with the folder it leaves empty", async () => {
  const p = await pair({ keep: "k", "d/e/gone": "g", other: "o" });
  await p.all();
  await p.B.remove("/d");
  expect(await p.all()).toEqual(["a:d/e/gone"]);
  expect(await tree(p.A)).toEqual({ keep: "k", other: "o" });
  expect(await p.A.exists("/d")).toBe(false);
});

test("deleted on one side and changed on the other: the changed file comes back", async () => {
  const p = await pair({ f: "old", g: "g", h: "h" });
  await p.all();
  await p.A.remove("/f");
  await write(p.B, "f", "new text");
  expect(await p.all()).toEqual(["a:f"]);
  expect((await tree(p.A)).f).toBe("new text");
});

test("changed on both sides: a conflict, both left as they are, until a person picks one", async () => {
  const p = await pair({ f: "0", g: "g" });
  await p.all();
  await write(p.A, "f", "from A");
  await write(p.B, "f", "from B");
  await write(p.A, "g", "goes on");
  expect(await p.all()).toEqual(["b:g"]);
  expect(await p.sync.pending()).toEqual([{ path: "f", state: "conflict" }]);
  expect([(await tree(p.A)).f, (await tree(p.B)).f]).toEqual(["from A", "from B"]);
  await p.reopen();
  expect(await p.all()).toEqual([]);
  await p.sync.keep("f", "b");
  await drain(p.sync);
  expect(await tree(p.A)).toEqual({ f: "from B", g: "goes on" });
  expect(await p.sync.pending()).toEqual([]);
  expect(await p.all()).toEqual([]);
});

test("a first run with different files of one name is a conflict; made the same by hand, none", async () => {
  const p = await pair({ f: "A" }, { f: "B" });
  expect(await p.all()).toEqual([]);
  expect(await p.sync.pending()).toEqual([{ path: "f", state: "conflict" }]);
  await write(p.A, "f", "B");
  expect(await p.all()).toEqual([]);
  expect(await p.sync.pending()).toEqual([]);
});

test("a file saved again with the same content is not copied", async () => {
  const p = await pair({ f: "same" });
  await p.all();
  await write(p.A, "f", "same");
  expect(await p.all()).toEqual([]);
});

test("a storage that comes back empty empties nothing: the deletions wait for a person", async () => {
  const p = await pair({ one: "1", two: "2", three: "3" });
  await p.all();
  for (const f of ["one", "two", "three"]) await p.B.remove(`/${f}`);
  expect(await p.all()).toEqual([]);
  expect(await p.sync.pending()).toEqual(
    ["one", "three", "two"].map((path) => ({ path, state: "held", side: "b" })),
  );
  await p.reopen();
  expect(await p.all()).toEqual([]);
  expect(await p.sync.settleHeld("restore")).toBe(3);
  await drain(p.sync);
  expect(await tree(p.B)).toEqual({ one: "1", two: "2", three: "3" });
  // and deleted, when a person says so
  for (const f of ["one", "two", "three"]) await p.B.remove(`/${f}`);
  await p.all();
  await p.sync.settleHeld("delete");
  await drain(p.sync);
  expect(await tree(p.A)).toEqual({});
  expect(await p.sync.pending()).toEqual([]);
});

test("half of many files deleted at once waits; the other changes go on", async () => {
  const names = Array.from({ length: 10 }, (_, i) => `f${i}`);
  const p = await pair(Object.fromEntries(names.map((n) => [n, n])));
  await p.all();
  for (const n of names.slice(0, 5)) await p.A.remove(`/${n}`);
  await write(p.B, "new", "n");
  expect(await p.all()).toEqual(["a:new"]);
  expect(await p.sync.pending()).toHaveLength(5);
});

test("only what is told changed is looked at: a file, a folder, a deletion", async () => {
  const p = await pair({ "d/one": "1", "d/two": "2", x: "x", y: "y" });
  await p.all();
  p.wrote.length = 0;
  await write(p.A, "d/three", "3");
  await p.A.remove("/d/one");
  await write(p.A, "x", "not told");
  expect(await p.sync.touch("a", ["d"])).toBe(2);
  await drain(p.sync);
  expect(p.wrote.sort()).toEqual(["b:d/one", "b:d/three"]);
  expect(await p.all()).toEqual(["b:x"]);
});

test("told changed while its size and time stay the same: its content says", async () => {
  const p = await pair({ f: "aa", g: "g" });
  await p.all();
  p.wrote.length = 0;
  // a store whose times are whole seconds
  const stats = p.A.stats.bind(p.A);
  const before = await stats("/f");
  await write(p.A, "f", "bb");
  p.A.stats = async (path: string) => (path === "/f" ? before : stats(path));
  expect(await p.sync.touch("a", ["f"])).toBe(1);
  await drain(p.sync);
  expect(p.wrote).toEqual(["b:f"]);
  expect((await tree(p.B)).f).toBe("bb");
  expect(await p.sync.touch("a", ["f"])).toBe(0);
});

test("a copy the host stopped in the middle of is made again, not a conflict", async () => {
  const text = "a long text ".repeat(50);
  const p = await pair({ f: "old", g: "g" });
  await p.all();
  await write(p.A, "f", text);
  const B = p.B;
  const cut = new Proxy(B, {
    get(target, prop) {
      if (prop !== "write") {
        const v = Reflect.get(target, prop, target);
        return typeof v === "function" ? v.bind(target) : v;
      }
      return async (path: string) => {
        await writeText(B, path, text.slice(0, 100));
        throw new Error("the host stopped");
      };
    },
  });
  await p.reopen({ b: cut });
  await p.all();
  expect(await p.sync.failed()).toMatchObject([{ path: "f" }]);
  expect((await tree(B)).f).toHaveLength(100);
  await p.reopen();
  expect(await p.all()).toEqual(["b:f"]);
  expect((await tree(B)).f).toBe(text);
  expect(await p.sync.pending()).toEqual([]);
  expect(await p.sync.failed()).toEqual([]);
});

test("a file edited while it is copied: the other side gets the last version", async () => {
  const p = await pair({ f: "one" });
  const A = p.A;
  let edited = false;
  const busy = new Proxy(A, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target);
      if (prop !== "read") return typeof v === "function" ? v.bind(target) : v;
      return async function* (path: string) {
        const bytes: Uint8Array[] = [];
        for await (const c of A.read(path)) bytes.push(c);
        if (path === "/f" && !edited) {
          edited = true;
          await write(A, "f", "one and two");
        }
        yield* bytes;
      };
    },
  });
  await p.reopen({ a: busy });
  await p.all();
  expect((await tree(p.B)).f).toBe("one and two");
  await p.reopen();
  expect(await p.all()).toEqual([]);
});

test("a change made while a run goes on is not lost", async () => {
  const p = await pair({ f: "one", g: "g" });
  await p.all();
  await write(p.A, "f", "two");
  await p.sync.touch("a", ["f"]);
  const step = p.sync.step();
  await write(p.A, "f", "three!");
  await p.sync.touch("a", ["f"]);
  await step;
  await drain(p.sync);
  expect((await tree(p.B)).f).toBe("three!");
});

test("a run cut short goes on where it stopped", async () => {
  const names = Array.from({ length: 40 }, (_, i) => `f${i}`);
  const p = await pair(Object.fromEntries(names.map((n) => [n, n])));
  expect(await p.sync.look()).toBe(40);
  const { done, left } = await p.sync.step();
  expect(done + left).toBe(40);
  expect(left).toBeGreaterThan(0);
  await p.reopen();
  await drain(p.sync); // no new look
  expect(Object.keys(await tree(p.B))).toHaveLength(40);
  expect(p.wrote).toHaveLength(40);
});

test("a storage that fails to list changes nothing, and tells", async () => {
  const p = await pair({ f: "f" });
  await p.all();
  const list = p.B.list.bind(p.B);
  p.B.list = () => {
    throw new Error("out of reach");
  };
  await expect(p.sync.look()).rejects.toThrow("out of reach");
  p.B.list = list;
  expect(await p.all()).toEqual([]);
});

test("dot files, node_modules, what .projectignore names and what is left out stay as they are", async () => {
  const p = await pair(
    {
      ".git/config": "g",
      "node_modules/x": "x",
      "tmp/t": "t",
      secret: "s",
      ok: "ok",
      ".projectignore": "tmp/\n",
    },
    {},
    { ignore: (path) => path === "secret" },
  );
  expect(await p.all()).toEqual(["b:ok"]);
});

test("a file replaced by a folder, and a file where the other side has a folder", async () => {
  const p = await pair({ x: "file", keep: "k", more: "m" });
  await p.all();
  await p.A.remove("/x");
  await write(p.A, "x/inner", "i");
  await p.all();
  await p.all();
  expect(await tree(p.B)).toEqual({ keep: "k", more: "m", "x/inner": "i" });
  const q = await pair({ x: "file" }, { "x/inner": "i" });
  await q.all();
  expect(await q.sync.pending()).toContainEqual({ path: "x", state: "kinds" });
  expect(await q.sync.failed()).toMatchObject([{ path: "x/inner" }]);
  expect(await tree(q.A)).toEqual({ x: "file" });
});

test("times in whole seconds from one call and in full from the other are one time", async () => {
  const p = await pair({ f: "f", g: "g" });
  const stats = p.B.stats.bind(p.B);
  p.B.stats = async (path: string) => {
    const s = await stats(path);
    return s?.kind === "file"
      ? { ...s, lastModified: Math.floor(s.lastModified / 1000) * 1000 }
      : s;
  };
  await p.all();
  let read = 0;
  const reads = p.B.read.bind(p.B);
  p.B.read = (...args) => {
    read++;
    return reads(...args);
  };
  await p.reopen();
  read = 0;
  expect(await p.all()).toEqual([]);
  expect(read).toBeLessThanOrEqual(1); // (.projectignore)
});

/** `files`, but `path` reads as its first `bytes` bytes, without an error, as a disk's does when it
 * may not be read. */
const cutShort = (files: FilesApi, path: string, bytes = 0): FilesApi =>
  new Proxy(files, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target);
      if (prop !== "read") return typeof v === "function" ? v.bind(target) : v;
      return (at: string) => files.read(at, at === path ? { start: 0, length: bytes } : {});
    },
  });

test("a file that cannot be read whole replaces nothing, and is copied once it can be", async () => {
  const p = await pair({ f: "good content", g: "g" });
  await p.all();
  await write(p.A, "f", "a newer version");
  for (const bytes of [0, 5]) {
    await p.reopen({ a: cutShort(p.A, "/f", bytes) });
    expect(await p.all()).toEqual([]);
    expect((await tree(p.B)).f).toBe("good content");
    expect(await p.sync.failed()).toEqual([{ path: "f", error: "It could not be read whole" }]);
  }
  await p.reopen();
  expect(await p.all()).toEqual(["b:f"]);
  expect((await tree(p.B)).f).toBe("a newer version");
});

test("two files that cannot be read are not taken for the same", async () => {
  const p = await pair({ f: "from A" }, { f: "from B" });
  await p.reopen({ a: cutShort(p.A, "/f"), b: cutShort(p.B, "/f") });
  await p.all();
  expect(await p.sync.count()).toBe(0);
  expect(await p.sync.failed()).toHaveLength(1);
});

test("a folder that is there and lists nothing: its files wait for a person", async () => {
  const kept = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`k${i}`, "k"]));
  const p = await pair({ ...kept, "p/one": "1", "p/q/two": "2" });
  await p.all();
  const { A } = p;
  // as a disk does for a folder it may not read
  const inP = (path: string) => path.replace(/^\/?/, "/").startsWith("/p/");
  const closed = new Proxy(A, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target);
      if (prop === "stats") return async (path: string) => (inP(path) ? undefined : A.stats(path));
      if (prop === "list")
        return async function* (path: string, options?: { recursive?: boolean }) {
          if (path === "/p") return;
          for await (const e of A.list(path, options)) if (!inP(e.path)) yield e;
        };
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  await p.reopen({ a: closed });
  expect(await p.all()).toEqual([]);
  expect((await p.sync.pending()).map(({ path, state }) => [path, state])).toEqual([
    ["p/one", "held"],
    ["p/q/two", "held"],
  ]);
  await p.reopen();
  expect(await p.all()).toEqual([]);
  expect(await p.sync.pending()).toEqual([]);
  expect(await tree(p.B)).toEqual(await tree(A));
  // a folder deleted whole goes at once; one emptied by a person, once they say so
  await A.remove("/p/one");
  await A.remove("/p/q");
  await p.all();
  expect(await p.sync.pending()).toHaveLength(2);
  await p.sync.settleHeld("delete");
  await drain(p.sync);
  expect(Object.keys(await tree(p.B)).sort()).toEqual(Object.keys(kept).sort());
});

test.each([
  ["typed on B meanwhile"],
  // the beginning of A's version, as a copy cut half way is
  ["one"],
  [""],
])(
  "a file edited on the other side while its copy is on its way is kept: a conflict (%j)",
  async (typed) => {
    const p = await pair({ f: "one\ntwo", g: "g" });
    await p.all();
    await write(p.A, "f", "one\ntwo\nthree");
    let edit = true;
    const A = p.A;
    const slow = new Proxy(A, {
      get(target, prop) {
        const v = Reflect.get(target, prop, target);
        if (prop !== "read") return typeof v === "function" ? v.bind(target) : v;
        return async function* (path: string) {
          yield* A.read(path);
          if (path === "/f" && edit) {
            edit = false;
            await write(p.B, "f", typed);
          }
        };
      },
    });
    await p.reopen({ a: slow });
    expect(await p.all()).toEqual([]);
    expect((await tree(p.B)).f).toBe(typed);
    await p.all();
    expect(await p.sync.pending()).toEqual([{ path: "f", state: "conflict" }]);
  },
);

test("a file edited on the other side after a copy that failed is kept: a conflict", async () => {
  const p = await pair({ f: "one\ntwo", g: "g" });
  await p.all();
  await write(p.A, "f", "one\ntwo\nthree");
  await p.reopen({ a: cutShort(p.A, "/f") });
  await p.all();
  await write(p.B, "f", "one");
  await p.reopen();
  expect(await p.all()).toEqual([]);
  expect((await tree(p.B)).f).toBe("one");
  expect(await p.sync.pending()).toEqual([{ path: "f", state: "conflict" }]);
});

test("a deletion the storage refuses is told and tried again; the file does not come back", async () => {
  const p = await pair({ "d/x": "x", k: "k", l: "l" });
  await p.all();
  await p.B.remove("/d/x");
  const remove = p.A.remove.bind(p.A);
  p.A.remove = async () => false;
  for (let i = 0; i < 2; i++) {
    expect(await p.all()).toEqual([]);
    expect(await p.sync.failed()).toEqual([{ path: "d/x", error: "It could not be deleted" }]);
  }
  p.A.remove = remove;
  expect(await p.all()).toEqual(["a:d/x"]);
  expect(await tree(p.B)).toEqual({ k: "k", l: "l" });
});

test("one file in a folder that cannot be read is not taken for deleted", async () => {
  const p = await pair({ "p/one": "1", k: "k", l: "l" });
  await p.all();
  const { A } = p;
  const closed = new Proxy(A, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target);
      if (prop === "stats")
        return async (path: string) => (path === "/p/one" ? undefined : A.stats(path));
      if (prop === "list")
        return async function* (path: string, options?: { recursive?: boolean }) {
          if (path === "/p") throw new Error("EACCES: permission denied");
          for await (const e of A.list(path, options)) if (e.path !== "/p/one") yield e;
        };
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  await p.reopen({ a: closed });
  expect(await p.all()).toEqual([]);
  expect(await p.sync.pending()).toEqual([{ path: "p/one", state: "held", side: "a" }]);
  await p.reopen();
  expect(await p.all()).toEqual([]);
  expect(await p.sync.pending()).toEqual([]);
  // the last file of a folder that a person deleted goes at once
  await A.remove("/p/one");
  expect(await p.all()).toEqual(["b:p/one"]);
});
