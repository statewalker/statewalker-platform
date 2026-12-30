// Three folders as one FilesApi: what became of each file since the base, on either side.

import { type FilesApi, readText, writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { OverlayFiles, type OverlayInfo, sameBytes } from "../src/overlay.js";

type Files = Record<string, string>;
async function folder(files: Files): Promise<FilesApi> {
  const api = new MemFilesApi();
  for (const [path, text] of Object.entries(files)) await writeText(api, `/${path}`, text);
  return api;
}
async function overlay(left: Files, base: Files | undefined, right: Files) {
  return new OverlayFiles({
    left: await folder(left),
    right: await folder(right),
    ...(base && { base: await folder(base) }),
  });
}
async function states(o: OverlayFiles) {
  const out: Record<string, string> = {};
  for (const row of await o.rows()) {
    const { state, left, right, merges } = await o.compare(row);
    // what is told at a glance is what comparing the bytes tells
    const glance = o.glance(row);
    if (glance) expect(glance).toEqual({ path: row.path, state, left, right });
    out[row.path] = `${state} ${left}/${right}${merges ? " merges" : ""}`;
  }
  return out;
}

const LINES = "one\ntwo\nthree\nfour\nfive\nsix\nseven\n";

test("each file says what became of it on both sides", async () => {
  const o = await overlay(
    {
      "same.txt": "x",
      "left.txt": "L",
      "right.txt": "x",
      "both.txt": "B",
      "clash.txt": "L",
      "apart.txt": LINES.replace("one", "1"),
      "new/left.txt": "n",
      "new/both.txt": "n",
      "new/clash.txt": "l",
      "gone-right.txt": "x",
      "gone-right-changed.txt": "L",
    },
    {
      "same.txt": "x",
      "left.txt": "x",
      "right.txt": "x",
      "both.txt": "x",
      "clash.txt": "x",
      "apart.txt": LINES,
      "gone-left.txt": "x",
      "gone-right.txt": "x",
      "gone-right-changed.txt": "x",
      "gone-both.txt": "x",
    },
    {
      "same.txt": "x",
      "left.txt": "x",
      "right.txt": "R!",
      "both.txt": "B",
      "clash.txt": "R",
      "apart.txt": LINES.replace("seven", "7"),
      "new/both.txt": "n",
      "new/clash.txt": "r",
      "gone-left.txt": "x",
    },
  );
  expect(await states(o)).toEqual({
    "same.txt": "same same/same",
    "left.txt": "changed changed/same",
    "right.txt": "changed same/changed",
    "both.txt": "changed changed/changed",
    "clash.txt": "conflict changed/changed",
    "apart.txt": "changed changed/changed merges",
    "new/left.txt": "new new/same",
    "new/both.txt": "new new/new",
    "new/clash.txt": "conflict new/new",
    "gone-left.txt": "deleted deleted/same",
    "gone-right.txt": "deleted same/deleted",
    "gone-right-changed.txt": "conflict changed/deleted",
    "gone-both.txt": "deleted deleted/deleted",
  });
});

test("with two folders, the base is the right one", async () => {
  const o = await overlay({ a: "1", b: "x", n: "n" }, undefined, { a: "2", b: "x", d: "d" });
  expect(await states(o)).toEqual({
    a: "changed changed/same",
    b: "same same/same",
    n: "new new/same",
    d: "deleted deleted/same",
  });
});

test("a file on one side where the other has a folder is a conflict; both are told", async () => {
  const o = await overlay({ x: "file" }, {}, { "x/a.txt": "in it" });
  expect(await states(o)).toEqual({ x: "conflict new/same", "x/a.txt": "new same/new" });
  expect(await o.compare(await o.row("x"))).toMatchObject({ state: "conflict" });
});

test("a folder that became a file on one side alone is no conflict", async () => {
  const both = { "x/a.txt": "in it" };
  const gone = { x: "new new/same", "x/a.txt": "deleted deleted/same" };
  for (const base of [undefined, both]) {
    const o = await overlay({ x: "file" }, base, both);
    expect(await states(o)).toEqual(gone);
    expect(await o.compare(await o.row("x"))).toMatchObject({ state: "new" });
  }
  // the other side changed a file there, or put one in
  const changed = await overlay({ x: "file" }, both, { "x/a.txt": "changed" });
  expect(await states(changed)).toMatchObject({ "x/a.txt": "conflict deleted/changed" });
  const more = await overlay({ x: "file" }, both, { ...both, "x/b.txt": "more" });
  expect(await states(more)).toMatchObject({ x: "conflict new/same" });
  expect(await more.compare(await more.row("x"))).toMatchObject({ state: "conflict" });
});

test("as many files as it takes are compared, one more is refused", async () => {
  const files = { a: "1", b: "2" };
  const of = async (right: Files) =>
    new OverlayFiles({ left: await folder(files), right: await folder(right), most: 2 }).rows();
  expect(await of(files)).toHaveLength(2);
  await expect(of({ ...files, c: "3" })).rejects.toThrow("more than 2");
});

test("whether versions merge is recalled, not found out again", async () => {
  const told = new Map<string, boolean>();
  const o = new OverlayFiles({
    left: await folder({ a: LINES.replace("one", "1") }),
    base: await folder({ a: LINES }),
    right: await folder({ a: LINES.replace("seven", "7") }),
    async recall(_row, places, find) {
      const key = places.join();
      const is = told.get(key) ?? (await find());
      told.set(key, is);
      return is;
    },
  });
  expect(await states(o)).toEqual({ a: "changed changed/changed merges" });
  expect(told.get("left,base,right")).toBe(true);
  told.set("left,base,right", false);
  expect(await states(o)).toEqual({ a: "conflict changed/changed" });
});

test("what a build made is left out: git's data, packages, files an ignore file names", async () => {
  const o = await overlay(
    {
      ".gitignore": "dist\n*.log\n",
      ".git/HEAD": "ref",
      "node_modules/p/index.js": "p",
      "node_modules-notes.txt": "n",
      "pkg/node_modules/q/index.js": "q",
      "pkg/node_modules.md": "m",
      "pkg/z.txt": "z",
      "dist/out.js": "o",
      "kept.log": "1",
    },
    { ".gitignore": "dist\n*.log\n", "kept.log": "1" },
    { ".gitignore": "dist\n*.log\n", "kept.log": "2" },
  );
  expect(Object.keys(await states(o)).sort()).toEqual([
    ".gitignore",
    "kept.log",
    "node_modules-notes.txt",
    "pkg/node_modules.md",
    "pkg/z.txt",
  ]);
  expect(o.ignored).toBe(1);
});

test("it is a FilesApi: deleted files listed too, each entry with its state, read as merged", async () => {
  const o = await overlay(
    { "d/a.txt": LINES.replace("one", "1"), "c.txt": "L\n", "new.txt": "n" },
    { "d/a.txt": LINES, "c.txt": "x\n", "gone.txt": "g" },
    { "d/a.txt": LINES.replace("seven", "7"), "c.txt": "R\n", "gone.txt": "g" },
  );
  const list = async (path: string, options = {}) => {
    const out: OverlayInfo[] = [];
    for await (const e of o.list(path, options)) out.push(e);
    return out;
  };
  expect((await list("/")).map((e) => [e.path, e.kind, e.compared?.state])).toEqual([
    ["/c.txt", "file", "conflict"],
    ["/d", "directory", undefined],
    ["/gone.txt", "file", "deleted"],
    ["/new.txt", "file", "new"],
  ]);
  expect((await list("/", { recursive: true, after: "/d" })).map((e) => e.path)).toEqual([
    "/d/a.txt",
    "/gone.txt",
    "/new.txt",
  ]);
  const merged = LINES.replace("one", "1").replace("seven", "7");
  expect(await readText(o, "/d/a.txt")).toBe(merged);
  expect(await o.stats("/d/a.txt")).toMatchObject({ size: merged.length });
  expect(await readText(o, "/c.txt")).toBe("<<<<<<< left\nL\n=======\nR\n>>>>>>> right\n");
  expect(await readText(o, "/gone.txt")).toBe("g");
  expect(await o.exists("/none")).toBe(false);
  await expect(o.write("/x", [])).rejects.toThrow(/read-only/);
});

test("bytes are compared however they are cut", async () => {
  async function* cut(text: string, n: number) {
    for (let i = 0; i < text.length; i += n) yield new TextEncoder().encode(text.slice(i, i + n));
  }
  expect(await sameBytes(cut("abcdefg", 2), cut("abcdefg", 3))).toBe(true);
  expect(await sameBytes(cut("abcdefg", 2), cut("abcdefG", 3))).toBe(false);
  expect(await sameBytes(cut("abc", 2), cut("abcd", 3))).toBe(false);
  expect(await sameBytes(cut("", 2), cut("", 3))).toBe(true);
});
