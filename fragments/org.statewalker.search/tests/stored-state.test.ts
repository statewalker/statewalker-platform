// Its stored state (statewalker/statewalker-root#1027): what an instance stored in the form before
// the chain's steps filled its indexes is read by nobody, and gone with the first file put.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { serverInstance } from "@statewalker/core.host/testing";
import type { SqlStorage } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { server } from "../src/server.js";
import { shipModel } from "./model.js";

/** An instance's own SQLite storage, in memory. */
function storage(): SqlStorage {
  const db = new DatabaseSync(":memory:");
  const exec = (sql: string, ...bind: unknown[]) => {
    const rows = db.prepare(sql).all(...(bind as SQLInputValue[]));
    return { toArray: () => rows };
  };
  return {
    sql: { exec: exec as SqlStorage["sql"]["exec"] },
    transaction: async (closure) => {
      db.exec("SAVEPOINT tx");
      try {
        const out = await closure();
        db.exec("RELEASE tx");
        return out;
      } catch (e) {
        db.exec("ROLLBACK TO tx");
        db.exec("RELEASE tx");
        throw e;
      }
    },
  };
}

const project = "resource://notes";
const ways = { meaning: false, parts: false };

test("an index of the form before is made anew", async () => {
  const doc = { path: "old.md", hash: "h1", blocks: [{ key: "k", title: "Old", text: "Old" }] };
  const one = serverInstance(server, {
    [`doc/${encodeURIComponent(project)}/old.md`]: doc,
    [`pending/${encodeURIComponent(project)}/old.md`]: "h1",
    [`index/${project}`]: "i1",
    "index/next": 1,
    [`scanned/${project}`]: 7,
  });
  Object.assign(one.ctx, { storage: storage() });
  const scopes = [{ project, prefix: "" }];
  expect(await one.call("status", scopes, ways)).toMatchObject([{ documents: 0, indexed: 7 }]);
  const file = { path: "new.md", hash: "h2", sections: [{ key: "new", title: "New" }] };
  const rev = await one.call("put", project, file, [["0.0", "New\ntext"]], 0);
  expect(await one.call("status", scopes, ways)).toEqual([{ project, documents: 1, blocks: 1 }]);
  expect(await one.call("search", scopes, "text old", { limit: 5, ways })).toMatchObject([
    { path: "new.md", key: "new", piece: 0, by: ["words"] },
  ]);
  const keys = Object.keys(one.stored());
  expect(keys.filter((k) => /^(doc|pending|scanned)\//.test(k))).toEqual([]);
  // the same file again is the same; another one has another number, and is first out of the rest
  expect(await one.call("put", project, file, [], 0)).toBe(rev);
  await one.call("cut", project, "new.md", rev, [["0.0", "New\ntext"]], 0);
  const next = await one.call("put", project, { ...file, hash: "h3" }, [["0.0", "New\nwords"]], 0);
  expect(next).toBeGreaterThan(rev as number);
  const parts = { limit: 5, ways: { ...ways, parts: true } };
  expect(await one.call("search", scopes, "ext", parts)).toEqual([]);
  // a step that comes late, with the file as it was, adds nothing
  await one.call("cut", project, "new.md", rev, [["0.0", "New\ntext"]], 0);
  expect(await one.call("search", scopes, "ext", parts)).toEqual([]);
});

test("the index of parts tells which files can't hold a word, and says nothing of the others", async () => {
  const one = serverInstance(server);
  Object.assign(one.ctx, { storage: storage() });
  const texts = { "a.md": "smartphones", "b.md": "cars", "c.md": "not cut yet" };
  for (const [path, text] of Object.entries(texts)) {
    const file = { path, hash: path, sections: [{ key: "k", title: "T" }] };
    const rev = await one.call("put", project, file, [["0.0", text]], 0);
    if (path !== "c.md") await one.call("cut", project, path, rev, [["0.0", text]], 0);
  }
  const files = async (parts: boolean, words?: string[]) =>
    (
      (await one.call("files", [{ project, prefix: "" }], {
        ways: { meaning: false, parts },
        ...(words ? { words } : {}),
      })) as { path: string }[]
    ).map((f) => f.path);
  expect(await files(true, ["martPH"])).toEqual(["a.md", "c.md"]);
  expect(await files(true, ["martPH", "cars"])).toEqual(["a.md", "b.md", "c.md"]);
  expect(await files(true)).toEqual(["a.md", "b.md", "c.md"]);
  expect(await files(false, ["martPH"])).toEqual(["a.md", "b.md", "c.md"]);
});

test("a step that goes on after a drop brings back no part of the index", async () => {
  const shipped = await shipModel();
  const read = (file: string) => readFile(join(shipped, ID, file)).catch(() => undefined);
  const one = serverInstance(server);
  Object.assign(one.ctx, {
    storage: storage(),
    shipped: {
      read: async (file: string, range?: { offset: number; length: number }) => {
        const bytes = await read(file);
        return range ? bytes?.subarray(range.offset, range.offset + range.length) : bytes;
      },
    },
  });
  const all = { meaning: true, parts: true };
  const scopes = [{ project, prefix: "", ways: all }];
  const count = async () => ((await one.call("status", scopes, all)) as object[])[0];
  const file = { path: "a.md", hash: "h1", sections: [{ key: "a", title: "A" }] };
  const blocks: [string, string][] = [["0.0", "car"]];
  const [first, last] = [
    { first: true, last: false },
    { first: false, last: true },
  ];
  const rev = (await one.call("put", project, file, blocks, 0)) as number;
  // the vectors dropped between two parts of a file: the second is not all of it
  expect(await one.call("embed", project, "a.md", rev, blocks, first, 0)).toBe(true);
  await one.call("dropVectors", project);
  expect(await one.call("embed", project, "a.md", rev, blocks, last, 0)).toBe(false);
  expect(await count()).toMatchObject({ documents: 1, meaning: 0 });
  const { vectors } = (await one.call("drops", project)) as { vectors: number };
  expect(await one.call("embed", project, "a.md", rev, blocks, first, vectors)).toBe(true);
  expect(await one.call("embed", project, "a.md", rev, blocks, last, vectors)).toBe(false);
  expect(await count()).toMatchObject({ meaning: 1 });
  // off before there is an index of parts, or any at all: the steps that run are to make none
  const by = { on: true, parts: true };
  await one.call("follow", [{ project, on: true, parts: false, by }]);
  await one.call("cut", project, "a.md", rev, blocks, 0);
  expect(await count()).toMatchObject({ parts: 0 });
  await one.call("follow", [{ project, on: false, parts: false, by }]);
  expect(await one.call("put", project, { ...file, path: "b.md" }, blocks, 0)).toBeUndefined();
  expect(await count()).toMatchObject({ documents: 0 });
  expect(await one.call("indexed")).toEqual([]);
  // off as before, it is not dropped once more
  const drops = await one.call("drops", project);
  await one.call("follow", [{ project, on: false, parts: false }]);
  expect(await one.call("drops", project)).toEqual(drops);
});
